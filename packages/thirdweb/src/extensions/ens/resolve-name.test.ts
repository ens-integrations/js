import { setupServer } from "msw/node";
import { encodeAbiParameters } from "viem";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  gatewayMock,
  OFFCHAIN_LOOKUP_CHAIN,
  offchainLookupRpcMock,
} from "../../../test/src/mocks/ccip-read.js";
import { TEST_CLIENT } from "../../../test/src/test-clients.js";
import { UNIVERSAL_RESOLVER_ADDRESS } from "./constants.js";
import { resolveName } from "./resolve-name.js";

// skip this test suite if there is no secret key available to test with
// TODO: remove reliance on secret key during unit tests entirely
describe.runIf(process.env.TW_SECRET_KEY)("ENS:resolve-name", () => {
  it("should resolve ENS", async () => {
    const ens = await resolveName({
      // vitalik.eth
      address: "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045",
      client: TEST_CLIENT,
    });
    expect(ens).toBe("vitalik.eth");
  });

  it("should return null if no ENS exists for the address", async () => {
    const ens = await resolveName({
      address: "0xc6248746A9CA5935ae722E2061347A5897548c03",
      client: TEST_CLIENT,
    });
    expect(ens).toBeNull();
  });
});

describe("resolveName of an address with an offchain name", () => {
  const server = setupServer();

  beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
  afterEach(() => server.resetHandlers());
  afterAll(() => server.close());

  it("returns the name", async () => {
    server.use(
      gatewayMock(),
      offchainLookupRpcMock({
        result: encodeAbiParameters(
          [{ type: "string" }, { type: "address" }, { type: "address" }],
          [
            "found.offchain.eth",
            UNIVERSAL_RESOLVER_ADDRESS,
            UNIVERSAL_RESOLVER_ADDRESS,
          ],
        ),
      }),
    );

    await expect(
      resolveName({
        address: "0x0000000000000000000000000000000000000101",
        client: TEST_CLIENT,
        resolverChain: OFFCHAIN_LOOKUP_CHAIN,
      }),
    ).resolves.toBe("found.offchain.eth");
  });

  it("returns null when the name points to another address", async () => {
    server.use(
      gatewayMock(),
      offchainLookupRpcMock({
        // ReverseAddressMismatch(string,bytes)
        error: { code: 3, data: "0xef9c03ce", message: "execution reverted" },
      }),
    );

    await expect(
      resolveName({
        address: "0x0000000000000000000000000000000000000102",
        client: TEST_CLIENT,
        resolverChain: OFFCHAIN_LOOKUP_CHAIN,
      }),
    ).resolves.toBeNull();
  });
});
