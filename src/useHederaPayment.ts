import { useState, useRef, useCallback, useEffect } from 'react';
import {
  DAppConnector,
  HederaChainId,
  HederaJsonRpcMethod,
  HederaSessionEvent,
} from '@hashgraph/hedera-wallet-connect';
import { AccountId, Hbar, LedgerId, TransferTransaction } from '@hiero-ledger/sdk';

const TIMEOUT_MS = 120_000;

type ConnectorEntry = { connector: DAppConnector; network: string; projectId: string };

const connectorCache = new Map<string, ConnectorEntry>();
const pendingCache = new Map<string, Promise<ConnectorEntry>>();

const cacheKey = (network: string, pid: string) => `${network}:${pid}`;

const toMsg = (e: unknown): string =>
  e instanceof Error ? e.message : typeof e === 'string' ? e : 'Unexpected error.';

async function getConnectorEntry(network: string, pid: string): Promise<ConnectorEntry> {
  const key = cacheKey(network, pid);
  const hit = connectorCache.get(key);
  if (hit) return hit;
  const pending = pendingCache.get(key);
  if (pending) return pending;

  const ledgerId = network === 'mainnet' ? LedgerId.MAINNET : LedgerId.TESTNET;
  const chainId = network === 'mainnet' ? HederaChainId.Mainnet : HederaChainId.Testnet;

  if (typeof window === 'undefined') throw new Error('Browser environment required.');

  const promise = (async () => {
    const connector = new DAppConnector(
      {
        name: 'Hedera React Pay',
        description: 'Accept HBAR payments with a single React component.',
        url: window.location.origin,
        icons: [],
      },
      ledgerId,
      pid,
      Object.values(HederaJsonRpcMethod),
      [HederaSessionEvent.ChainChanged, HederaSessionEvent.AccountsChanged],
      [chainId],
    );
    await connector.init({ logger: 'error' });
    const entry: ConnectorEntry = { connector, network, projectId: pid };
    connectorCache.set(key, entry);
    pendingCache.delete(key);
    return entry;
  })();

  pendingCache.set(key, promise);
  promise.catch(() => pendingCache.delete(key));
  return promise;
}

export interface UseHederaPaymentOptions {
  projectId: string;
  network?: 'mainnet' | 'testnet';
}

export interface UseHederaPaymentResult {
  accountId: string | null;
  isConnected: boolean;
  loading: boolean;
  error: string | null;
  connectWallet: () => Promise<string>;
  sendPayment: (params: { receiverAccountId: string; amount: number; memo?: string }) => Promise<string>;
}

export function useHederaPayment({
  projectId,
  network = 'testnet',
}: UseHederaPaymentOptions): UseHederaPaymentResult {
  const net = network === 'mainnet' ? 'mainnet' : 'testnet';
  const pid = projectId.trim();

  const [accountId, setAccountId] = useState<string | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const accountIdRef = useRef<string | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resolveRef = useRef<((id: string) => void) | null>(null);
  const rejectRef = useRef<((e: Error) => void) | null>(null);
  const connectPromiseRef = useRef<Promise<string> | null>(null);

  const clearPending = useCallback(() => {
    if (timeoutRef.current) { clearTimeout(timeoutRef.current); timeoutRef.current = null; }
    resolveRef.current = null;
    rejectRef.current = null;
    connectPromiseRef.current = null;
  }, []);

  const markConnected = useCallback((id: string) => {
    accountIdRef.current = id;
    setAccountId(id);
    setIsConnected(true);
    setError(null);
    if (resolveRef.current) { resolveRef.current(id); clearPending(); }
  }, [clearPending]);

  const markDisconnected = useCallback(() => {
    accountIdRef.current = null;
    setAccountId(null);
    setIsConnected(false);
    if (rejectRef.current) { rejectRef.current(new Error('Wallet disconnected.')); clearPending(); }
  }, [clearPending]);

  useEffect(() => {
    if (!pid) return;
    let alive = true;
    let cleanup: (() => void) | undefined;

    accountIdRef.current = null;
    setAccountId(null);
    setIsConnected(false);

    getConnectorEntry(net, pid).then(({ connector }) => {
      if (!alive) return;

      const firstSigner = connector.signers[0];
      if (firstSigner) markConnected(firstSigner.getAccountId().toString());

      const wc = connector.walletConnectClient;
      if (!wc) return;

      const onSessionChange = () => {
        const signer = connector.signers[0];
        if (signer) markConnected(signer.getAccountId().toString());
        else markDisconnected();
      };
      const onSessionDelete = () => markDisconnected();

      wc.on('session_event', onSessionChange);
      wc.on('session_update', onSessionChange);
      wc.on('session_delete', onSessionDelete);
      wc.on('session_expire', onSessionDelete);

      cleanup = () => {
        wc.off('session_event', onSessionChange);
        wc.off('session_update', onSessionChange);
        wc.off('session_delete', onSessionDelete);
        wc.off('session_expire', onSessionDelete);
      };
    }).catch((e) => {
      if (alive) setError(toMsg(e));
    });

    return () => { alive = false; cleanup?.(); };
  }, [net, pid, markConnected, markDisconnected]);

  const ensureConnected = useCallback(async (): Promise<string> => {
    if (accountIdRef.current) return accountIdRef.current;
    if (connectPromiseRef.current) return connectPromiseRef.current;

    const { connector } = await getConnectorEntry(net, pid);
    const existing = connector.signers[0];
    if (existing) {
      const id = existing.getAccountId().toString();
      markConnected(id);
      return id;
    }

    const promise = new Promise<string>((resolve, reject) => {
      resolveRef.current = resolve;
      rejectRef.current = reject;
    });
    connectPromiseRef.current = promise;

    timeoutRef.current = setTimeout(() => {
      if (rejectRef.current) { rejectRef.current(new Error('Wallet connection timed out.')); clearPending(); }
    }, TIMEOUT_MS);

    connector.openModal().then(() => {
      const signer = connector.signers[0];
      if (signer) markConnected(signer.getAccountId().toString());
      else if (rejectRef.current) {
        rejectRef.current(new Error('Wallet connection cancelled.'));
        clearPending();
      }
    }).catch((e) => {
      if (rejectRef.current) { rejectRef.current(new Error(toMsg(e))); clearPending(); }
    });

    return promise;
  }, [net, pid, markConnected, clearPending]);

  const connectWallet = useCallback(async (): Promise<string> => {
    setError(null);
    setLoading(true);
    try {
      return await ensureConnected();
    } catch (e) {
      const msg = toMsg(e);
      setError(msg);
      throw new Error(msg);
    } finally {
      setLoading(false);
    }
  }, [ensureConnected]);

  const sendPayment = useCallback(
    async ({ receiverAccountId, amount, memo }: { receiverAccountId: string; amount: number; memo?: string }): Promise<string> => {
      if (!receiverAccountId) throw new Error('Receiver account ID is required.');
      if (!Number.isFinite(amount) || amount <= 0) throw new Error('Amount must be a positive number.');

      setError(null);
      setLoading(true);
      try {
        const senderIdStr = await ensureConnected();
        const { connector } = await getConnectorEntry(net, pid);

        const senderId = AccountId.fromString(senderIdStr);
        const receiverId = AccountId.fromString(receiverAccountId);
        const tinybars = new Hbar(amount).toTinybars();
        if (tinybars.equals(0)) throw new Error('Amount is too small to send.');

        const tx = new TransferTransaction()
          .addHbarTransfer(senderId, Hbar.fromTinybars(tinybars.negate()))
          .addHbarTransfer(receiverId, Hbar.fromTinybars(tinybars));
        if (memo) tx.setTransactionMemo(memo);

        const signer = connector.getSigner(senderId);
        await tx.freezeWithSigner(signer);
        const result = await tx.executeWithSigner(signer);
        return result.transactionId.toString();
      } catch (e) {
        const msg = toMsg(e);
        setError(msg);
        throw new Error(msg);
      } finally {
        setLoading(false);
      }
    },
    [ensureConnected, net, pid],
  );

  return { accountId, isConnected, loading, error, connectWallet, sendPayment };
}
