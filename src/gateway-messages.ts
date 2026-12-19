import type { StateConsumer } from '../config/state-consumer.ts';

/** The MCP JSON-RPC messages sent to the gateway's hub channel. */
export interface GatewayMessages extends StateConsumer {}
