import { buildApp, healthHandler } from '../src/server/http.js';
export default healthHandler(buildApp());
