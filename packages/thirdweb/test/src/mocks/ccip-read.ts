import { HttpResponse, http } from "msw";
import { encodeErrorResult, type Hex, parseAbi } from "viem";
import { ethereum } from "../../../src/chains/chain-definitions/ethereum.js";
import { UNIVERSAL_RESOLVER_ADDRESS } from "../../../src/extensions/ens/constants.js";

const CALLBACK_SELECTOR = "0xaabbccdd";

export const GATEWAY_URL = "https://gateway.test/{sender}/{data}.json";

export const OFFCHAIN_LOOKUP_CHAIN = {
  ...ethereum,
  rpc: "https://rpc.test",
};

export const offchainLookupError = (urls = [GATEWAY_URL]) => ({
  code: 3,
  data: encodeErrorResult({
    abi: parseAbi([
      "error OffchainLookup(address sender, string[] urls, bytes callData, bytes4 callbackFunction, bytes extraData)",
    ]),
    args: [UNIVERSAL_RESOLVER_ADDRESS, urls, "0x1234", CALLBACK_SELECTOR, "0x"],
    errorName: "OffchainLookup",
  }),
  message: "execution reverted",
});

/**
 * RPC on which every read reverts with `OffchainLookup`, and the callback with the gateway response gives `callback`
 */
export const offchainLookupRpcMock = (
  callback:
    | { result: Hex }
    | { error: { code: number; data: Hex; message: string } },
) =>
  http.post(OFFCHAIN_LOOKUP_CHAIN.rpc, async ({ request }) => {
    const requests = (await request.json()) as {
      id: number;
      params: [{ data: Hex }];
    }[];
    return HttpResponse.json(
      requests.map(({ id, params }) => ({
        id,
        jsonrpc: "2.0",
        ...(params[0].data.startsWith(CALLBACK_SELECTOR)
          ? callback
          : { error: offchainLookupError() }),
      })),
    );
  });

export const gatewayMock = () =>
  http.get("https://gateway.test/:sender/:file", () =>
    HttpResponse.json({ data: "0xbeef" }),
  );
