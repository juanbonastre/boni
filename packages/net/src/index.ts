export { embeddedIpv4, ipv6Bytes, isBlockedAddress } from "./address.ts";
export {
  fetchText,
  NetSafetyError,
  type SafeFetchOptions,
  type SafeFetchResult,
  safeLookup,
} from "./fetch.ts";
export { type JsonRequest, requestJson } from "./json.ts";
export { askWeb, type WebAnswer, WebError, type WebKeyHeader, type WebTestOptions } from "./web.ts";
