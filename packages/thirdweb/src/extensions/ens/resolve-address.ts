import { ethereum } from "../../chains/chain-definitions/ethereum.js";
import type { Chain } from "../../chains/types.js";
import type { ThirdwebClient } from "../../client/client.js";
import { ZERO_ADDRESS } from "../../constants/addresses.js";
import { getContract } from "../../contract/contract.js";
import { getAddress, isAddress } from "../../utils/address.js";
import { toHex } from "../../utils/encoding/hex.js";
import { namehash } from "../../utils/ens/namehash.js";
import { packetToBytes } from "../../utils/ens/packetToBytes.js";
import { withCache } from "../../utils/promise/withCache.js";
import { encodeAddr } from "./__generated__/AddressResolver/read/addr.js";
import {
  decodeResolveResult,
  resolve,
} from "./__generated__/UniversalResolver/read/resolve.js";
import { UNIVERSAL_RESOLVER_ADDRESS } from "./constants.js";

/**
 * @extension ENS
 */
export type ResolveAddressOptions = {
  client: ThirdwebClient;
  name: string;
  resolverAddress?: string;
  resolverChain?: Chain;
};

/**
 * Resolves an ENS name to an Ethereum address.
 * @param options - The options for resolving an ENS address.
 * @example
 * ```ts
 * import { resolveAddress } from "thirdweb/extensions/ens";
 * const address = await resolveAddress({
 *    client,
 *    name: "vitalik.eth",
 * });
 * ```
 *
 * Resolve an address to a Basename.
 * ```ts
 * import { resolveAddress, BASENAME_RESOLVER_ADDRESS } from "thirdweb/extensions/ens";
 * import { base } from "thirdweb/chains";
 * const address = await resolveAddress({
 *    client,
 *    name: "myk.base.eth",
 *    resolverAddress: BASENAME_RESOLVER_ADDRESS,
 *    resolverChain: base,
 * });
 * ```
 * @extension ENS
 * @returns A promise that resolves to the Ethereum address.
 */
export async function resolveAddress(options: ResolveAddressOptions) {
  const { client, name, resolverAddress, resolverChain } = options;
  if (isAddress(name)) {
    return getAddress(name);
  }
  return withCache(
    async () => {
      const contract = getContract({
        address: resolverAddress || UNIVERSAL_RESOLVER_ADDRESS,
        chain: resolverChain || ethereum,
        client,
      });
      const data = encodeAddr({ name: namehash(name) });
      let isOffchain = false;
      const result = await resolve({
        contract,
        data,
        name: toHex(packetToBytes(name)),
      }).catch(async (error) => {
        const { followOffchainLookup } = await import(
          "../../utils/ens/followOffchainLookup.js"
        );
        const response = await followOffchainLookup({ contract, error });
        isOffchain = true;
        return decodeResolveResult(response);
      });
      const resolvedAddress = getAddress(`0x${result[0].slice(-40)}`);

      // Gateways can answer with the zero address for a name that does not exist
      if (isOffchain && resolvedAddress === ZERO_ADDRESS) {
        throw new Error(`No address found for ENS name: ${name}`);
      }

      return resolvedAddress;
    },
    {
      cacheKey: `ens:addr:${resolverChain?.id || 1}:${name}`,
      // 1min cache
      cacheTime: 60 * 1000,
    },
  );
}
