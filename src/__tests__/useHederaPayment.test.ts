import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

// --- Shared mock objects (must be defined before vi.mock calls) ---

const mockSignClient = { on: vi.fn(), off: vi.fn() };

const mockConnector = {
  signers: [] as { getAccountId: () => { toString: () => string } }[],
  walletConnectClient: mockSignClient,
  init: vi.fn().mockResolvedValue(undefined),
  openModal: vi.fn().mockResolvedValue({}),
  getSigner: vi.fn().mockReturnValue({}),
};

vi.mock('@hashgraph/hedera-wallet-connect', () => ({
  DAppConnector: vi.fn().mockImplementation(() => mockConnector),
  HederaChainId: { Mainnet: 'hedera:mainnet', Testnet: 'hedera:testnet' },
  HederaJsonRpcMethod: {
    GetNodeAddresses: 'hedera_getNodeAddresses',
    ExecuteTransaction: 'hedera_executeTransaction',
    SignMessage: 'hedera_signMessage',
    SignAndExecuteQuery: 'hedera_signAndExecuteQuery',
    SignAndExecuteTransaction: 'hedera_signAndExecuteTransaction',
    SignTransaction: 'hedera_signTransaction',
  },
  HederaSessionEvent: { ChainChanged: 'chainChanged', AccountsChanged: 'accountsChanged' },
}));

vi.mock('@hiero-ledger/sdk', () => {
  const tinybars = { equals: () => false, negate: () => ({}) };
  function Hbar(_: number) { return { toTinybars: () => tinybars }; }
  (Hbar as any).fromTinybars = () => ({});
  return {
    LedgerId: { MAINNET: 'mainnet', TESTNET: 'testnet' },
    AccountId: { fromString: (s: string) => ({ toString: () => s }) },
    Hbar,
    TransferTransaction: function () {
      const self: any = {
        addHbarTransfer: () => self,
        setTransactionMemo: () => self,
        freezeWithSigner: vi.fn().mockResolvedValue(undefined),
        executeWithSigner: vi.fn().mockResolvedValue({
          transactionId: { toString: () => '0.0.1234@1234567890.000000000' },
        }),
      };
      return self;
    },
  };
});

// Import AFTER mocks are registered
import { useHederaPayment } from '../useHederaPayment';

// Each test gets a unique project ID to avoid the module-level connector cache
let pidSeed = 0;
const nextPid = () => `proj-${pidSeed++}`;

const fakeSigner = (accountId = '0.0.12345') => ({
  getAccountId: () => ({ toString: () => accountId }),
});

// Flush pending microtasks and settle React state
const flush = () => act(async () => { await Promise.resolve(); });

describe('useHederaPayment', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockConnector.signers = [];
    mockConnector.init.mockResolvedValue(undefined);
    mockConnector.openModal.mockResolvedValue({});
    mockConnector.getSigner.mockReturnValue({});
  });

  // Helper: render the hook and wait for the connector to initialise
  async function renderAndFlush(pid = nextPid()) {
    const hook = renderHook(() => useHederaPayment({ projectId: pid, network: 'testnet' }));
    // Give the connector init promise time to resolve and state to settle
    await flush();
    return hook;
  }

  describe('initial state', () => {
    it('starts disconnected with no error', async () => {
      const { result } = await renderAndFlush();
      expect(result.current.accountId).toBeNull();
      expect(result.current.isConnected).toBe(false);
      expect(result.current.loading).toBe(false);
      expect(result.current.error).toBeNull();
    });

    it('exposes connectWallet and sendPayment functions', async () => {
      const { result } = await renderAndFlush();
      expect(typeof result.current.connectWallet).toBe('function');
      expect(typeof result.current.sendPayment).toBe('function');
    });
  });

  describe('connectWallet', () => {
    it('uses existing signer without opening modal', async () => {
      mockConnector.signers = [fakeSigner()];
      const { result } = await renderAndFlush();

      let accountId = '';
      await act(async () => {
        accountId = await result.current.connectWallet();
      });

      expect(accountId).toBe('0.0.12345');
      expect(result.current.isConnected).toBe(true);
      expect(mockConnector.openModal).not.toHaveBeenCalled();
    });

    it('opens modal when no existing session and resolves with accountId', async () => {
      mockConnector.openModal.mockImplementation(() => {
        mockConnector.signers = [fakeSigner('0.0.99999')];
        return Promise.resolve({});
      });
      const { result } = await renderAndFlush();

      let accountId = '';
      await act(async () => {
        accountId = await result.current.connectWallet();
      });

      expect(accountId).toBe('0.0.99999');
      expect(result.current.isConnected).toBe(true);
      expect(result.current.accountId).toBe('0.0.99999');
      expect(mockConnector.openModal).toHaveBeenCalledTimes(1);
    });

    it('deduplicates concurrent connectWallet calls', async () => {
      mockConnector.openModal.mockImplementation(() => {
        mockConnector.signers = [fakeSigner()];
        return Promise.resolve({});
      });
      const { result } = await renderAndFlush();

      const [id1, id2] = await act(async () =>
        Promise.all([result.current.connectWallet(), result.current.connectWallet()]),
      );

      expect(id1).toBe('0.0.12345');
      expect(id2).toBe('0.0.12345');
      // Second call reuses the pending promise, modal only opens once
      expect(mockConnector.openModal).toHaveBeenCalledTimes(1);
    });

    it('sets error and throws when modal rejects', async () => {
      mockConnector.openModal.mockRejectedValue(new Error('User rejected'));
      const { result } = await renderAndFlush();

      await act(async () => {
        await expect(result.current.connectWallet()).rejects.toThrow('User rejected');
      });

      expect(result.current.error).toBe('User rejected');
      expect(result.current.isConnected).toBe(false);
    });

    it('throws and sets error when modal closes with no signer', async () => {
      mockConnector.openModal.mockResolvedValue({});
      // signers stays empty after modal
      const { result } = await renderAndFlush();

      await act(async () => {
        await expect(result.current.connectWallet()).rejects.toThrow();
      });

      expect(result.current.error).toBeTruthy();
    });
  });

  describe('sendPayment', () => {
    it('returns transaction ID on success', async () => {
      mockConnector.signers = [fakeSigner()];
      const { result } = await renderAndFlush();

      let txId = '';
      await act(async () => {
        txId = await result.current.sendPayment({
          receiverAccountId: '0.0.5678',
          amount: 1,
          memo: 'Test payment',
        });
      });

      expect(txId).toBe('0.0.1234@1234567890.000000000');
    });

    it('sends payment with memo when provided', async () => {
      mockConnector.signers = [fakeSigner()];
      const { result } = await renderAndFlush();

      await act(async () => {
        const txId = await result.current.sendPayment({
          receiverAccountId: '0.0.5678',
          amount: 2.5,
          memo: 'Order #42',
        });
        expect(txId).toBe('0.0.1234@1234567890.000000000');
      });
    });

    it('throws immediately for empty receiverAccountId', async () => {
      mockConnector.signers = [fakeSigner()];
      const { result } = await renderAndFlush();

      await act(async () => {
        await expect(
          result.current.sendPayment({ receiverAccountId: '', amount: 1 }),
        ).rejects.toThrow('Receiver account ID is required.');
      });
    });

    it('throws immediately for zero amount', async () => {
      mockConnector.signers = [fakeSigner()];
      const { result } = await renderAndFlush();

      await act(async () => {
        await expect(
          result.current.sendPayment({ receiverAccountId: '0.0.5678', amount: 0 }),
        ).rejects.toThrow('Amount must be a positive number.');
      });
    });

    it('throws immediately for negative amount', async () => {
      mockConnector.signers = [fakeSigner()];
      const { result } = await renderAndFlush();

      await act(async () => {
        await expect(
          result.current.sendPayment({ receiverAccountId: '0.0.5678', amount: -1 }),
        ).rejects.toThrow('Amount must be a positive number.');
      });
    });

    it('sets loading to false after payment completes', async () => {
      mockConnector.signers = [fakeSigner()];
      const { result } = await renderAndFlush();

      await act(async () => {
        await result.current.sendPayment({ receiverAccountId: '0.0.5678', amount: 1 });
      });

      expect(result.current.loading).toBe(false);
    });

    it('sets error state when wallet connection fails during payment', async () => {
      // No pre-existing signers; openModal will reject → error propagates through try/catch
      mockConnector.openModal.mockRejectedValue(new Error('Connection failed'));
      const { result } = await renderAndFlush();

      await act(async () => {
        await expect(
          result.current.sendPayment({ receiverAccountId: '0.0.5678', amount: 1 }),
        ).rejects.toThrow('Connection failed');
      });

      expect(result.current.error).toBe('Connection failed');
      expect(result.current.loading).toBe(false);
    });
  });

  describe('network config', () => {
    it('defaults to testnet when network is omitted', async () => {
      const { result } = renderHook(() =>
        useHederaPayment({ projectId: nextPid() }),
      );
      await flush();
      // Just verifies the hook initialises without error
      expect(result.current.error).toBeNull();
    });
  });
});
