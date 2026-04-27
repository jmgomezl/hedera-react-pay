import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { HederaPayButton } from '../HederaPayButton';

vi.mock('../useHederaPayment', () => ({
  useHederaPayment: vi.fn(),
}));

import { useHederaPayment } from '../useHederaPayment';
const mockHook = vi.mocked(useHederaPayment);

const baseHook = {
  accountId: null,
  isConnected: false,
  loading: false,
  error: null,
  connectWallet: vi.fn(),
  sendPayment: vi.fn(),
};

const defaultProps = {
  projectId: 'test-project-id',
  receiverAccountId: '0.0.1234',
  amount: 1,
};

describe('HederaPayButton', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHook.mockReturnValue({ ...baseHook });
  });

  describe('rendering', () => {
    it('renders default button text', () => {
      render(<HederaPayButton {...defaultProps} />);
      expect(screen.getByRole('button')).toHaveTextContent('Pay with Hedera');
    });

    it('renders custom text prop', () => {
      render(<HederaPayButton {...defaultProps} text="Checkout Now" />);
      expect(screen.getByRole('button')).toHaveTextContent('Checkout Now');
    });

    it('shows Testnet badge for testnet network', () => {
      render(<HederaPayButton {...defaultProps} network="testnet" />);
      expect(screen.getByText('Testnet')).toBeInTheDocument();
    });

    it('hides Testnet badge for mainnet network', () => {
      render(<HederaPayButton {...defaultProps} network="mainnet" />);
      expect(screen.queryByText('Testnet')).not.toBeInTheDocument();
    });
  });

  describe('disabled states', () => {
    it('is disabled when projectId is empty', () => {
      render(<HederaPayButton {...defaultProps} projectId="" />);
      expect(screen.getByRole('button')).toBeDisabled();
    });

    it('is disabled when receiverAccountId is empty', () => {
      render(<HederaPayButton {...defaultProps} receiverAccountId="" />);
      expect(screen.getByRole('button')).toBeDisabled();
    });

    it('is disabled when amount is zero', () => {
      render(<HederaPayButton {...defaultProps} amount={0} />);
      expect(screen.getByRole('button')).toBeDisabled();
    });

    it('is disabled when amount is negative', () => {
      render(<HederaPayButton {...defaultProps} amount={-5} />);
      expect(screen.getByRole('button')).toBeDisabled();
    });

    it('is disabled when loading', () => {
      mockHook.mockReturnValue({ ...baseHook, loading: true });
      render(<HederaPayButton {...defaultProps} />);
      expect(screen.getByRole('button')).toBeDisabled();
    });
  });

  describe('status messages', () => {
    it('shows "WalletConnect project ID is required." when projectId is empty', () => {
      render(<HederaPayButton {...defaultProps} projectId="" />);
      expect(screen.getByText('WalletConnect project ID is required.')).toBeInTheDocument();
    });

    it('shows connection prompt when not connected', () => {
      render(<HederaPayButton {...defaultProps} />);
      expect(screen.getByText('Wallet will prompt to confirm the payment.')).toBeInTheDocument();
    });

    it('shows "Wallet connected." when isConnected is true', () => {
      mockHook.mockReturnValue({ ...baseHook, isConnected: true, accountId: '0.0.12345' });
      render(<HederaPayButton {...defaultProps} />);
      expect(screen.getByText('Wallet connected.')).toBeInTheDocument();
    });

    it('shows "Processing…" label while loading', () => {
      mockHook.mockReturnValue({ ...baseHook, loading: true });
      render(<HederaPayButton {...defaultProps} />);
      expect(screen.getByRole('button')).toHaveTextContent('Processing…');
    });

    it('hides status message while loading', () => {
      mockHook.mockReturnValue({ ...baseHook, loading: true });
      render(<HederaPayButton {...defaultProps} />);
      expect(screen.queryByText('Wallet will prompt to confirm the payment.')).not.toBeInTheDocument();
    });

    it('renders error message when hook has error', () => {
      mockHook.mockReturnValue({ ...baseHook, error: 'Connection failed' });
      render(<HederaPayButton {...defaultProps} />);
      expect(screen.getByText('Connection failed')).toBeInTheDocument();
    });
  });

  describe('interactions', () => {
    it('calls sendPayment with correct params on click', async () => {
      const sendPayment = vi.fn().mockResolvedValue('tx-123');
      mockHook.mockReturnValue({ ...baseHook, sendPayment });
      render(<HederaPayButton {...defaultProps} memo="Order #42" />);

      fireEvent.click(screen.getByRole('button'));
      await waitFor(() =>
        expect(sendPayment).toHaveBeenCalledWith({
          receiverAccountId: '0.0.1234',
          amount: 1,
          memo: 'Order #42',
        }),
      );
    });

    it('calls onTransactionSuccess with txId on successful payment', async () => {
      const sendPayment = vi.fn().mockResolvedValue('0.0.1234@1234567890.000000000');
      const onTransactionSuccess = vi.fn();
      mockHook.mockReturnValue({ ...baseHook, sendPayment });

      render(<HederaPayButton {...defaultProps} onTransactionSuccess={onTransactionSuccess} />);
      fireEvent.click(screen.getByRole('button'));

      await waitFor(() =>
        expect(onTransactionSuccess).toHaveBeenCalledWith('0.0.1234@1234567890.000000000'),
      );
    });

    it('calls onError with message when sendPayment rejects', async () => {
      const sendPayment = vi.fn().mockRejectedValue(new Error('Insufficient funds'));
      const onError = vi.fn();
      mockHook.mockReturnValue({ ...baseHook, sendPayment });

      render(<HederaPayButton {...defaultProps} onError={onError} />);
      fireEvent.click(screen.getByRole('button'));

      await waitFor(() => expect(onError).toHaveBeenCalledWith('Insufficient funds'));
    });

    it('does not call sendPayment when button is disabled', () => {
      const sendPayment = vi.fn();
      mockHook.mockReturnValue({ ...baseHook, sendPayment });
      render(<HederaPayButton {...defaultProps} projectId="" />);

      fireEvent.click(screen.getByRole('button'));
      expect(sendPayment).not.toHaveBeenCalled();
    });
  });

  describe('hook wiring', () => {
    it('passes network and projectId to useHederaPayment', () => {
      render(<HederaPayButton {...defaultProps} network="mainnet" projectId="my-pid" />);
      expect(mockHook).toHaveBeenCalledWith({ network: 'mainnet', projectId: 'my-pid' });
    });
  });
});
