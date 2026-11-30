export const TON_USDT_JETTON_MASTER = 'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs';
export const ARBITRUM_USDT_CONTRACT = '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9';
export const ARBITRUM_CHAIN_ID_HEX = '0xa4b1'; // 42161

/**
 * Generates an official Tonkeeper USDT Jetton transfer deep link (6 decimals on TON USDT)
 */
export function buildTonkeeperTransferUrl(
  recipientAddress: string,
  amountUsdt: number,
  comment = 'NexeraQuest payout'
): string {
  const microAmount = Math.max(1, Math.round(amountUsdt * 1_000_000));
  const params = new URLSearchParams({
    jetton: TON_USDT_JETTON_MASTER,
    amount: String(microAmount),
    text: comment,
  });
  return `https://app.tonkeeper.com/transfer/${encodeURIComponent(recipientAddress)}?${params.toString()}`;
}

/**
 * Returns public block explorer URL for TON or Arbitrum transaction hashes
 */
export function buildExplorerTxUrl(network: string, txHash: string): string | null {
  const net = network.toUpperCase();
  if (net === 'TON') {
    return `https://tonviewer.com/transaction/${encodeURIComponent(txHash)}`;
  }
  if (net === 'ARBITRUM' && /^0x[a-fA-F0-9]{64}$/.test(txHash.trim())) {
    return `https://arbiscan.io/tx/${encodeURIComponent(txHash.trim())}`;
  }
  if (net === 'POLYGON' && /^0x[a-fA-F0-9]{64}$/.test(txHash.trim())) {
    return `https://polygonscan.com/tx/${encodeURIComponent(txHash.trim())}`;
  }
  return null;
}

/**
 * Connects browser EVM wallet (MetaMask / Rabby / Coinbase) and returns primary address
 */
export async function connectBrowserEvmWallet(): Promise<string> {
  const eth = (window as any).ethereum;
  if (!eth) {
    throw new Error('No browser EVM wallet detected. Install MetaMask or paste your 0x address manually.');
  }
  const accounts: string[] = await eth.request({ method: 'eth_requestAccounts' });
  if (!accounts || accounts.length === 0) {
    throw new Error('No wallet account selected.');
  }
  return accounts[0];
}

/**
 * Sends USDT (ERC-20 transfer) on Arbitrum One via connected browser EVM wallet
 * and returns the broadcast transaction hash.
 */
export async function sendArbitrumUsdtViaBrowserWallet(
  recipientAddress: string,
  amountUsdt: number
): Promise<string> {
  const eth = (window as any).ethereum;
  if (!eth) {
    throw new Error('No browser EVM wallet detected. Transfer USDT manually and paste the tx hash.');
  }
  if (!/^0x[a-fA-F0-9]{40}$/.test(recipientAddress.trim())) {
    throw new Error('Invalid recipient 0x address.');
  }

  const accounts: string[] = await eth.request({ method: 'eth_requestAccounts' });
  const sender = accounts[0];
  if (!sender) {
    throw new Error('No sender account authorized.');
  }

  // Ensure wallet is switched to Arbitrum One (0xa4b1)
  const currentChain = await eth.request({ method: 'eth_chainId' });
  if (String(currentChain).toLowerCase() !== ARBITRUM_CHAIN_ID_HEX) {
    await eth.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: ARBITRUM_CHAIN_ID_HEX }],
    });
  }

  const microUsdt = BigInt(Math.round(amountUsdt * 1_000_000));
  const addrPadded = recipientAddress.trim().slice(2).toLowerCase().padStart(64, '0');
  const amountPadded = microUsdt.toString(16).padStart(64, '0');
  const data = `0xa9059cbb${addrPadded}${amountPadded}`;

  const txHash: string = await eth.request({
    method: 'eth_sendTransaction',
    params: [
      {
        from: sender,
        to: ARBITRUM_USDT_CONTRACT,
        data,
        value: '0x0',
      },
    ],
  });

  return txHash;
}
