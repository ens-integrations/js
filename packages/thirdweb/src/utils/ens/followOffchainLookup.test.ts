import { delay, HttpResponse, http } from "msw";
import { setupServer } from "msw/node";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import {
  GATEWAY_URL,
  gatewayMock,
  OFFCHAIN_LOOKUP_CHAIN,
  offchainLookupError,
  offchainLookupRpcMock,
} from "../../../test/src/mocks/ccip-read.js";
import { createThirdwebClient } from "../../client/client.js";
import { getContract } from "../../contract/contract.js";
import { UNIVERSAL_RESOLVER_ADDRESS } from "../../extensions/ens/constants.js";
import { followOffchainLookup } from "./followOffchainLookup.js";

const contract = getContract({
  address: UNIVERSAL_RESOLVER_ADDRESS,
  chain: OFFCHAIN_LOOKUP_CHAIN,
  client: createThirdwebClient({
    clientId: "test",
    config: { rpc: { fetch: { requestTimeoutMs: 500 } } },
  }),
});

const HANGING_GATEWAY_URL = "https://hanging.test/{sender}/{data}.json";

describe("followOffchainLookup", () => {
  const server = setupServer();
  const requests: Request[] = [];
  server.events.on("request:start", ({ request }) => {
    requests.push(request.clone());
  });

  beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
  beforeEach(() => {
    requests.length = 0;
    server.use(
      gatewayMock(),
      offchainLookupRpcMock({ result: "0xcafe" }),
      http.get("https://hanging.test/:sender/:file", async () => {
        await delay("infinite");
      }),
    );
  });
  afterEach(() => server.resetHandlers());
  afterAll(() => server.close());

  it("queries the gateway and returns the result of the callback", async () => {
    await expect(
      followOffchainLookup({ contract, error: offchainLookupError() }),
    ).resolves.toBe("0xcafe");

    const [gatewayRequest, rpcRequest] = requests as [Request, Request];
    expect(gatewayRequest.url).toBe(
      `https://gateway.test/${contract.address}/0x1234.json`,
    );
    const [call] = await rpcRequest.json();
    expect(call.method).toBe("eth_call");
    expect(call.params[0].to).toBe(contract.address);
    expect(call.params[0].data).toContain("beef");
  });

  it("posts to gateways without a {data} placeholder", async () => {
    server.use(
      http.post("https://gateway.test/", async ({ request }) => {
        expect(await request.json()).toMatchObject({ data: "0x1234" });
        return HttpResponse.json({ data: "0xbeef" });
      }),
    );

    await expect(
      followOffchainLookup({
        contract,
        error: offchainLookupError(["https://gateway.test/"]),
      }),
    ).resolves.toBe("0xcafe");
  });

  it("tries the next gateway when one fails or does not answer", async () => {
    server.use(
      http.get(
        "https://failing.test/:sender/:file",
        () => new HttpResponse(null, { status: 500 }),
      ),
    );

    await expect(
      followOffchainLookup({
        contract,
        error: offchainLookupError([
          "https://failing.test/{sender}/{data}.json",
          HANGING_GATEWAY_URL,
          GATEWAY_URL,
        ]),
      }),
    ).resolves.toBe("0xcafe");
  });

  it("rejects when no gateway answers in time", async () => {
    await expect(
      followOffchainLookup({
        contract,
        error: offchainLookupError([HANGING_GATEWAY_URL]),
      }),
    ).rejects.toThrow("did not answer within 500 ms");
  });

  it("rethrows the RPC error when the callback reverts", async () => {
    const error = {
      code: 3,
      data: "0x12345678",
      message: "reverted",
    } as const;
    server.use(offchainLookupRpcMock({ error }));

    await expect(
      followOffchainLookup({ contract, error: offchainLookupError() }),
    ).rejects.toEqual(error);
    // no retry: one gateway request and one callback
    expect(requests).toHaveLength(2);
  });

  it("rethrows errors that are not an offchain lookup", async () => {
    const error = { code: 3, data: "0x77209fe8", message: "reverted" };

    await expect(followOffchainLookup({ contract, error })).rejects.toBe(error);
    expect(requests).toHaveLength(0);
  });
});
