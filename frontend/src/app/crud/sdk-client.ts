import { SessionService } from '../session.service';
// SDK generated from the backend swagger.json (see backend/openapi-ts.config.ts,
// design D10). Paths inside are absolute (`/api/v1/...`), so an empty baseUrl
// keeps every request same-origin: dev-proxy in `ng serve`, reverse proxy in prod.
import {
  createClient,
  createConfig,
} from '../../../../backend/test/generated/client/client/index';

/**
 * Builds a browser-dedicated hey-api client: relative baseUrl (same origin as
 * the UI) plus the x-api-key header and the 401 → session expiry handling that
 * `authInterceptor` provides for HttpClient calls but a raw fetch client lacks.
 * Each service instance gets its own client, so Jest test instances never
 * share interceptor state.
 */
export function createFrontendClient(session: SessionService) {
  const sdkClient = createClient(createConfig({ baseUrl: '' }));
  sdkClient.interceptors.request.use((request) => {
    const apiKey = session.apiKey();
    if (apiKey) {
      request.headers.set('x-api-key', apiKey);
    }
    return request;
  });
  sdkClient.interceptors.response.use((response) => {
    // Mirror authInterceptor: a rejected key ends the session immediately.
    if (response.status === 401) {
      session.expire();
    }
    return response;
  });
  return sdkClient;
}
