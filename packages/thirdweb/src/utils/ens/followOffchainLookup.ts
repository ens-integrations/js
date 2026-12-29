import { BaseError, createClient, custom, offchainLookup } from "viem";
import type { ThirdwebContract } from "../../contract/contract.js";
import { getRpcClient } from "../../rpc/rpc.js";
import type { Hex } from "../encoding/hex.js";
import { requestGateway } from "./requestGateway.js";

// OffchainLookup(address,string[],bytes,bytes4,bytes)
const OFFCHAIN_LOOKUP_SELECTOR = "0x556f1830";

const DEFAULT_GATEWAY_TIMEOUT_MS = 10_000;

function hasRevertData(error: unknown): error is { data: Hex } {
  return (
    typeof error === "object" &&
    error !== null &&
    "data" in error &&
    typeof error.data === "string"
  );
}

/**
 * Completes a contract read that reverted with `OffchainLookup` (CCIP Read, ERC-3668).
 * Any other error is re-thrown as is.
 * @returns The raw result of the read, once the gateway response was verified onchain.
 * @internal
 */
export async function followOffchainLookup(options: {
  contract: ThirdwebContract;
  error: unknown;
}): Promise<Hex> {
  const { contract, error } = options;
  if (
    !hasRevertData(error) ||
    !error.data.startsWith(OFFCHAIN_LOOKUP_SELECTOR)
  ) {
    throw error;
  }

  const request = getRpcClient({
    chain: contract.chain,
    client: contract.client,
  });
  const timeoutMs =
    contract.client.config?.rpc?.fetch?.requestTimeoutMs ??
    DEFAULT_GATEWAY_TIMEOUT_MS;

  try {
    return await offchainLookup(
      createClient({
        ccipRead: {
          request: (parameters) => requestGateway({ ...parameters, timeoutMs }),
        },
        // reverts are final, no need to retry them
        transport: custom({ request }, { retryCount: 0 }),
      }),
      { data: error.data, to: contract.address as Hex },
    );
  } catch (e) {
    // surface the RPC error itself, same as a read that does not go offchain
    const rpcError = e instanceof BaseError ? e.walk(hasRevertData) : null;
    throw rpcError ?? e;
  }
}
