import { buildApp, rpcHandler } from '../src/server/http.js';
export const config = { maxDuration: 60 };
export default rpcHandler(buildApp());
