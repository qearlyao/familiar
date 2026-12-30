import { createServer } from "node:http";
import type { WebAuthMode } from "../config/index.js";
import { refreshContactNote, setContactNotePath } from "../conversation/contact-note.js";
import { DefaultLcmSummarizer } from "../memory/lcm/summarizer.js";
import { setAddedModelsPath } from "../models/added-models.js";
import { loadPersona, parsePersonaName } from "../prompting/persona.js";
import type { ChannelContext } from "../runtime/channel.js";
import type { ConversationRuntime } from "../runtime/conversation-runtime.js";
import { registerWebAgentRoutes } from "./agent-routes.js";
import { createAuth, loadWebSessionStore } from "./auth.js";
import { registerWebAuthRoutes } from "./auth-routes.js";
import { registerWebBookRoutes } from "./book-routes.js";
import { attachWebSocketBrowser, browserPageCommand, browserViewport } from "./browser-stream.js";
import { registerWebClippingRoutes } from "./clippings.js";
import { registerWebConfigRoutes } from "./config-routes.js";
import { registerWebConversationRoutes } from "./conversation-routes.js";
import { registerWebDiaryRoutes } from "./diary-routes.js";
import { createWebEventHub } from "./event-hub.js";
import { registerWebFileRoutes } from "./file-routes.js";
import { registerWebGalleryRoutes } from "./gallery-routes.js";
import { createWebRequestListener, sendText } from "./http.js";
import { registerWebKeptFileRoutes } from "./kept-file-routes.js";
import { registerWebMcpRoutes } from "./mcp-routes.js";
import { createWebPushService } from "./push.js";
import { registerWebPushRoutes } from "./push-routes.js";
import { createWebRouteRegistry } from "./routes.js";
import { createWebRuntimeActions } from "./runtime-actions.js";
import { registerWebSkillRoutes } from "./skill-routes.js";
import { serveStatic } from "./static.js";
import { attachWebSocketStream } from "./stream.js";
import type { WebDaemon } from "./types.js";
import { attachWebSocketVoice, registerWebVoiceRoutes } from "./voice.js";
import { registerWebVoiceCallRoutes, type VoiceCallDeps } from "./voice-call.js";
import { handleWakeRequest } from "./wake-routes.js";

export async function startWebDaemon({
	config,
	familiarAgent,
	core: agentCore,
	modelRuntime,
	restart,
}: ChannelContext): Promise<WebDaemon> {
	setAddedModelsPath(config.workspace.dataDir);
	setContactNotePath(config.persona.contact);
	await refreshContactNote();
	const persona = await loadPersona(config);
	const personaName = parsePersonaName(persona.soul);
	const webSessions = await loadWebSessionStore(config);
	const auth = createAuth(config, webSessions);
	const push = await createWebPushService(config);
	const eventHub = createWebEventHub(config, personaName, (messageId, text) =>
		push.notify({ title: personaName, body: text.slice(0, 160), tag: messageId }),
	);

	const getRuntime = async (channelKey?: string): Promise<ConversationRuntime> => {
		const runtime = await agentCore.getRuntimeForWebChannel(channelKey);
		eventHub.subscribeRuntime(runtime);
		return runtime;
	};

	const subscribeKnownRuntimes = async (): Promise<void> => {
		const sessions = await agentCore.getWebSessions();
		await Promise.all(
			sessions.map(async (session) => {
				const runtime = await agentCore.getRuntimeForWebChannel(session.key);
				eventHub.subscribeRuntime(runtime);
			}),
		);
	};

	const { route, handleApi } = createWebRouteRegistry(config, auth);
	const actions = createWebRuntimeActions({
		config,
		familiarAgent,
		agentCore,
		eventHub,
		personaName,
		restart,
	});

	registerWebAuthRoutes(route, auth, { authMode: config.web.authMode, personaName });
	registerWebConversationRoutes({
		route,
		config,
		auth,
		authMode: config.web.authMode,
		agentCore,
		getRuntime,
		personaName,
		actions,
		familiarAgent,
	});
	registerWebAgentRoutes({
		modelRuntime,
		route,
		config,
		familiarAgent,
		getRuntime,
		personaName,
		publish: eventHub.publish,
	});
	registerWebConfigRoutes(route, config, agentCore, familiarAgent, restart);
	registerWebMcpRoutes(route, config, familiarAgent, getRuntime);
	registerWebPushRoutes(route, push);
	registerWebBookRoutes(route, config, { getRuntime, drainJobs: actions.drainJobs });
	registerWebDiaryRoutes(route, config);
	registerWebFileRoutes(route, config);
	registerWebGalleryRoutes(route, config);
	registerWebKeptFileRoutes(route, config);
	registerWebClippingRoutes(route, config, { getRuntime, personaName });
	registerWebSkillRoutes(route, config);
	registerWebVoiceRoutes(route, config);
	const voiceCall: VoiceCallDeps = {
		config,
		familiarAgent,
		getMainRuntime: () => getRuntime(),
		personaName,
		summarizer: new DefaultLcmSummarizer(config, undefined, modelRuntime),
	};
	registerWebVoiceCallRoutes(route, voiceCall);

	await subscribeKnownRuntimes();

	const server = createServer(
		createWebRequestListener(async (request, response, url) => {
			if (await handleWakeRequest(config, agentCore.wake, request, response, url)) return;
			if (await handleApi(request, response, url)) return;
			if (await serveStatic(response, url.pathname)) return;
			sendText(response, 404, "Not found");
		}),
	);

	attachWebSocketVoice(server, {
		authorize: (request, pathname) => auth.authorize(request, pathname),
		config,
		call: voiceCall,
	});
	attachWebSocketBrowser(server, {
		authorize: (request, pathname) => auth.authorize(request, pathname),
		viewport: (session) => browserViewport(familiarAgent.mcp, session),
		page: (session, command) => browserPageCommand(familiarAgent.mcp, session, command),
	});
	attachWebSocketStream(server, {
		authorize: (request, pathname) => auth.authorize(request, pathname),
		eventHub,
		getRuntime,
		abort: (runtime) => familiarAgent.abort(runtime.channelKey),
		retry: actions.retryLatestAssistant,
		deleteLatest: actions.deleteLatestAssistant,
	});

	await new Promise<void>((resolveListen, rejectListen) => {
		server.once("error", rejectListen);
		server.listen(config.web.port, config.web.bindAddress, () => {
			server.off("error", rejectListen);
			resolveListen();
		});
	});
	console.log(`Web side-door listening on http://${config.web.bindAddress}:${config.web.port}`);

	return {
		server,
		async stop(): Promise<void> {
			eventHub.stop();
			await new Promise<void>((resolveClose, rejectClose) => {
				server.close((error) => (error ? rejectClose(error) : resolveClose()));
			});
		},
	};
}

export type { WebAuthMode, WebDaemon };
