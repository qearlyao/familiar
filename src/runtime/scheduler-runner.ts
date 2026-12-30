import type { AgentMessage } from "@earendil-works/pi-agent-core";

import type { FamiliarAgent } from "../agent/factory.js";
import { manageCron } from "../config/cron.js";
import type { Config } from "../config/index.js";
import type { CronJobConfig } from "../config/types.js";
import { userTextMessage } from "../models/messages.js";
import type { ConversationRuntime } from "./conversation-runtime.js";
import { runScheduledTurn, type ScheduledTurnDeps } from "./scheduled-turn.js";
import {
	appendSchedulerLog,
	buildCronInjectionText,
	buildHeartbeatInjectionText,
	dueCronSlot,
	formatIdleDuration,
	loadSchedulerState,
	type SchedulerLogEvent,
	type SchedulerState,
	saveSchedulerState,
	seedCronState,
} from "./scheduler.js";
import { heartbeatStillDue, TURN_SKIPPED } from "./turn.js";

export interface SchedulerRunnerDeps extends ScheduledTurnDeps {
	config: Config;
	familiarAgent: FamiliarAgent;
	resolveDefaultSession: () => Promise<{ runtime: ConversationRuntime }>;
}

export interface SchedulerRunner {
	start(): Promise<void>;
	rearmHeartbeat(): void;
	stop(): void;
}

export function createSchedulerRunner(deps: SchedulerRunnerDeps): SchedulerRunner {
	const { config, agentWork, familiarAgent, resolveDefaultSession } = deps;
	let heartbeatTimer: NodeJS.Timeout | undefined;
	let cronTimer: NodeJS.Timeout | undefined;
	let heartbeatQueued = false;
	let cronRunning = false;
	let schedulerState: SchedulerState = { cron: {} };

	const saveScheduler = async (): Promise<void> => {
		await saveSchedulerState(config.workspace.dataDir, schedulerState);
	};

	const initializeHeartbeatState = async (runtime: ConversationRuntime): Promise<void> => {
		if (!config.heartbeat.enabled || schedulerState.heartbeat) return;
		const now = Date.now();
		const lastUserInteractionAt = runtime.getLastUserInteractionAt();
		if (now - lastUserInteractionAt < config.heartbeat.idleThresholdMs) return;
		// Treat a cold start on an already-idle transcript as "we just fired at boot":
		// the standard cadence/first-fire branches in isHeartbeatDue then handle user-reply
		// vs. no-reply correctly without a separate suppression concept.
		schedulerState.heartbeat = { lastFiredAt: new Date(now).toISOString() };
		await saveScheduler();
	};

	const runHeartbeat = async (): Promise<void> => {
		if (!config.heartbeat.enabled) return;
		if (agentWork.activeOwner) return;
		if (heartbeatQueued) return;
		heartbeatQueued = true;
		let runtime: ConversationRuntime | undefined;
		try {
			const session = await resolveDefaultSession();
			runtime = session.runtime;
			const heartbeatRuntime = session.runtime;
			const now = Date.now();
			if (heartbeatRuntime.hasLiveWork()) return;
			const lastUserInteractionAt = heartbeatRuntime.getLastUserInteractionAt();
			if (!heartbeatStillDue(config, now, lastUserInteractionAt, schedulerState.heartbeat?.lastFiredAt)) {
				return;
			}

			await runScheduledTurn(deps, "heartbeat", heartbeatRuntime, async () => {
				const queuedNow = Date.now();
				const latestUserInteractionAt = heartbeatRuntime.getLastUserInteractionAt();
				if (
					heartbeatRuntime.hasLiveWork() ||
					!heartbeatStillDue(config, queuedNow, latestUserInteractionAt, schedulerState.heartbeat?.lastFiredAt)
				) {
					return TURN_SKIPPED;
				}
				schedulerState.heartbeat = { lastFiredAt: new Date(queuedNow).toISOString() };
				await saveScheduler();
				const text = buildHeartbeatInjectionText({ now: queuedNow, idleSince: latestUserInteractionAt });
				await heartbeatRuntime.noteRuntimeEvent(
					"heartbeat",
					`heartbeat stirred after ${formatIdleDuration(queuedNow - latestUserInteractionAt)}`,
				);
				// a scheduled turn opens with nothing behind it, and a system note needs a user turn
				// to sit behind, so harness text reaches the agent as user text
				return userTextMessage(text, queuedNow);
			});
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			await runtime?.noteRuntimeEvent("heartbeat_failed", message);
			await runtime?.appendError(`Heartbeat failed: ${message}`);
			console.error("Heartbeat failed", error);
		} finally {
			heartbeatQueued = false;
		}
	};

	// a fire later than this past its slot means downtime, not a tick that ran long behind other jobs
	const graceMs = Math.max(config.cron.pollMs, 5 * 60_000);

	const markCronSlotStarted = async (job: CronJobConfig, slot: string): Promise<void> => {
		schedulerState.cron[job.name] = {
			...schedulerState.cron[job.name],
			lastFiredSlot: slot,
			lastFiredAt: new Date().toISOString(),
		};
		await saveScheduler();
		// a once job is spent the moment it starts; parking it keeps the list from filling with dead jobs
		if (job.frequency === "once") {
			await manageCron(config, { action: "update", name: job.name, job: { enabled: false } }).catch((error) =>
				console.error(`Cron job ${job.name} could not be parked`, error),
			);
		}
	};

	const runCronJob = async (job: CronJobConfig, slot: string, runtime: ConversationRuntime): Promise<void> => {
		const log = (type: SchedulerLogEvent["type"], detail?: string) =>
			appendSchedulerLog(config.workspace.dataDir, {
				type,
				jobId: job.name,
				slot,
				deliveryMode: job.deliveryMode,
				detail,
			});
		const begin = async (): Promise<AgentMessage> => {
			const now = Date.now();
			const text = buildCronInjectionText({ job, now, state: schedulerState.cron[job.name], graceMs });
			await log("cron_started");
			await markCronSlotStarted(job, slot);
			await runtime.noteRuntimeEvent("cron", job.name);
			return userTextMessage(text, now);
		};
		await log("cron_due");
		if (job.deliveryMode === "follow_up" && agentWork.activeOwner === runtime.channelKey) {
			await familiarAgent.followUpMessage(runtime.channelKey, await begin(), { skipAmbient: true });
			await log("cron_completed", "queued as follow-up");
			return;
		}

		const fired = await runScheduledTurn(deps, `cron:${job.name}`, runtime, async () => {
			// identity, not name: manageCron swaps the object on every edit, so a job that was
			// changed, disabled, or deleted while this was queued is no longer in the list
			if (!config.cron.jobs.includes(job) || dueCronSlot(job, schedulerState.cron[job.name], Date.now()) !== slot)
				return TURN_SKIPPED;
			return begin();
		});
		if (!fired) {
			await log("cron_skipped", "job changed, disabled, removed, or slot already started before prompt");
			return;
		}
		await log("cron_completed");
	};

	// a deleted job's run record would otherwise outlive it forever, and a job recreated under the
	// same name would inherit it and skip the slot it had already fired
	const pruneCronState = async (): Promise<void> => {
		const live = new Set(config.cron.jobs.map((job) => job.name));
		const stale = Object.keys(schedulerState.cron).filter((name) => !live.has(name));
		if (stale.length === 0) return;
		for (const name of stale) delete schedulerState.cron[name];
		await saveScheduler();
	};

	const tickCron = async (): Promise<void> => {
		if (cronRunning) return;
		cronRunning = true;
		try {
			await pruneCronState();
			if (!config.cron.jobs.some((job) => job.enabled)) return;
			const session = await resolveDefaultSession();
			for (const job of config.cron.jobs) {
				if (!config.cron.jobs.includes(job)) continue;
				const seeded = seedCronState(job, schedulerState.cron[job.name], Date.now());
				if (seeded) {
					schedulerState.cron[job.name] = seeded;
					await saveScheduler();
				}
				const slot = dueCronSlot(job, schedulerState.cron[job.name], Date.now());
				if (!slot) continue;
				try {
					await runCronJob(job, slot, session.runtime);
				} catch (error) {
					const message = error instanceof Error ? error.message : String(error);
					await appendSchedulerLog(config.workspace.dataDir, {
						type: "cron_failed",
						jobId: job.name,
						slot,
						deliveryMode: job.deliveryMode,
						detail: message,
					});
					await session.runtime.appendError(`Cron job ${job.name} failed: ${message}`);
					console.error(`Cron job ${job.name} failed`, error);
				}
			}
		} finally {
			cronRunning = false;
		}
	};

	const tickHeartbeat = () => {
		void runHeartbeat().catch((error) => console.error("Heartbeat tick failed", error));
	};

	const rearmHeartbeat = (): void => {
		if (heartbeatTimer) {
			clearInterval(heartbeatTimer);
			heartbeatTimer = undefined;
		}
		if (config.heartbeat.enabled) {
			heartbeatTimer = setInterval(tickHeartbeat, Math.min(config.heartbeat.intervalMs, 60_000));
		}
	};

	const start = async (): Promise<void> => {
		schedulerState = await loadSchedulerState(config.workspace.dataDir);
		if (config.heartbeat.enabled) {
			await initializeHeartbeatState((await resolveDefaultSession()).runtime);
			rearmHeartbeat();
			tickHeartbeat();
		}
		const runCronTick = () => {
			void tickCron().catch((error) => console.error("Cron tick failed", error));
		};
		// Keep polling even with no jobs so ones added at runtime are picked up.
		cronTimer = setInterval(runCronTick, config.cron.pollMs);
		runCronTick();
	};

	const stop = (): void => {
		if (heartbeatTimer) clearInterval(heartbeatTimer);
		if (cronTimer) clearInterval(cronTimer);
	};

	return { start, rearmHeartbeat, stop };
}
