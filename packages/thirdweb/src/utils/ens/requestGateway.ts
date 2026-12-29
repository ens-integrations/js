import { type CcipRequestParameters, HttpRequestError, isHex } from "viem";
import type { Hex } from "../encoding/hex.js";

/**
 * Requests CCIP Read gateways in order, until one of them answers.
 * Same as `ccipRequest` from `viem`, but aborts requests that take longer than `timeoutMs`.
 * @internal
 */
export async function requestGateway(
  options: CcipRequestParameters & { timeoutMs: number },
): Promise<Hex> {
  const { data, sender, timeoutMs, urls } = options;
  let error = new Error("No CCIP Read gateway to request");

  for (const url of urls) {
    const body = url.includes("{data}") ? undefined : { data, sender };
    const controller = new AbortController();
    const timeout = timeoutMs
      ? setTimeout(() => controller.abort(), timeoutMs)
      : undefined;

    try {
      const response = await fetch(
        url.replace("{sender}", sender.toLowerCase()).replace("{data}", data),
        {
          body: body && JSON.stringify(body),
          headers: body ? { "Content-Type": "application/json" } : {},
          method: body ? "POST" : "GET",
          signal: controller.signal,
        },
      );
      if (!response.ok) {
        error = new HttpRequestError({
          body,
          details: response.statusText,
          status: response.status,
          url,
        });
        continue;
      }

      const isJson = response.headers
        .get("Content-Type")
        ?.startsWith("application/json");
      const result: unknown = isJson
        ? (await response.json()).data
        : await response.text();
      if (isHex(result)) {
        return result;
      }
      error = new HttpRequestError({
        body,
        details: "The gateway response is not a hex value",
        url,
      });
    } catch (e) {
      error = new HttpRequestError({
        body,
        details: controller.signal.aborted
          ? `The gateway did not answer within ${timeoutMs} ms`
          : (e as Error).message,
        url,
      });
    } finally {
      clearTimeout(timeout);
    }
  }

  throw error;
}
