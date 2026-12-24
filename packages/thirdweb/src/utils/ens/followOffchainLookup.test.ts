import { encodeErrorResult, parseAbi } from "viem";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ethereum } from "../../chains/chain-definitions/ethereum.js";
import { createThirdwebClient } from "../../client/client.js";
import { getContract } from "../../contract/contract.js";
import { getRpcClient } from "../../rpc/rpc.js";
import { followOffchainLookup } from "./followOffchainLookup.js";

vi.mock("../../rpc/rpc.js", () => ({ getRpcClient: vi.fn() }));

const contract = getContract({
  address: "0xeeeeeeee14d718c2b47d9923deab1335e144eeee",
  chain: ethereum,
  client: createThirdwebClient({ clientId: "test" }),
});

const offchainLookupError = {
  code: 3,
  data: encodeErrorResult({
    abi: parseAbi([
      "error OffchainLookup(address sender, string[] urls, bytes callData, bytes4 callbackFunction, bytes extraData)",
    ]),
    args: [
      contract.address as `0x${string}`,
      ["https://gateway.test/{sender}/{data}.json"],
      "0x1234",
      "0xaabbccdd",
      "0x",
    ],
    errorName: "OffchainLookup",
  }),
  message: "execution reverted",
};

describe("followOffchainLookup", () => {
  const request = vi.fn();
  const fetchMock = vi.fn();

  beforeEach(() => {
    request.mockReset();
    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => Response.json({ data: "0xbeef" }));
    vi.mocked(getRpcClient).mockReturnValue(request);
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("queries the gateway and returns the result of the callback", async () => {
    request.mockResolvedValue("0xcafe");

    await expect(
      followOffchainLookup({ contract, error: offchainLookupError }),
    ).resolves.toBe("0xcafe");

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `https://gateway.test/${contract.address}/0x1234.json`,
    );
    const { method, params } = request.mock.calls[0]?.[0] ?? {};
    expect(method).toBe("eth_call");
    expect(params[0].to).toBe(contract.address);
    expect(params[0].data.startsWith("0xaabbccdd")).toBe(true);
  });

  it("rethrows the RPC error when the callback reverts", async () => {
    const error = { code: 3, data: "0x12345678", message: "reverted" };
    request.mockRejectedValue(error);

    await expect(
      followOffchainLookup({ contract, error: offchainLookupError }),
    ).rejects.toBe(error);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("rethrows errors that are not an offchain lookup", async () => {
    const error = { code: 3, data: "0x77209fe8", message: "reverted" };

    await expect(followOffchainLookup({ contract, error })).rejects.toBe(error);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
