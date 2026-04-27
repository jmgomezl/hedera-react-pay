import React, { useMemo } from 'react';
import { useHederaPayment } from './useHederaPayment';

export interface HederaPayButtonProps {
  projectId: string;
  receiverAccountId: string;
  amount: number;
  memo?: string;
  network?: 'testnet' | 'mainnet';
  theme?: 'light' | 'dark' | 'custom';
  text?: string;
  onTransactionSuccess?: (txId: string) => void;
  onError?: (error: string) => void;
  style?: React.CSSProperties;
}

function getThemeTokens(theme: 'light' | 'dark' | 'custom') {
  if (theme === 'dark') {
    return {
      background: 'linear-gradient(140deg, #0b1120 0%, #111827 100%)',
      borderColor: '#1e293b',
      textColor: '#f8fafc',
      accent: '#38bdf8',
      shadow: '0 12px 24px rgba(2, 6, 23, 0.45)',
      badgeBg: 'rgba(148, 163, 184, 0.16)',
      badgeText: '#e2e8f0',
      subText: '#94a3b8',
      errorText: '#fca5a5',
    };
  }
  if (theme === 'custom') {
    return {
      background: '#0f172a',
      borderColor: '#0f172a',
      textColor: '#ffffff',
      accent: '#22c55e',
      shadow: '0 10px 20px rgba(15, 23, 42, 0.3)',
      badgeBg: 'rgba(255, 255, 255, 0.15)',
      badgeText: '#ffffff',
      subText: '#94a3b8',
      errorText: '#fca5a5',
    };
  }
  return {
    background: 'linear-gradient(135deg, #ffffff 0%, #f8fafc 100%)',
    borderColor: '#e2e8f0',
    textColor: '#0f172a',
    accent: '#2563eb',
    shadow: '0 12px 24px rgba(15, 23, 42, 0.12)',
    badgeBg: 'rgba(15, 23, 42, 0.06)',
    badgeText: '#334155',
    subText: '#64748b',
    errorText: '#b91c1c',
  };
}

const toMsg = (e: unknown): string =>
  e instanceof Error ? e.message : typeof e === 'string' ? e : 'Payment failed.';

export function HederaPayButton({
  projectId,
  receiverAccountId,
  amount,
  memo,
  network = 'testnet',
  theme = 'light',
  text,
  onTransactionSuccess,
  onError,
  style,
}: HederaPayButtonProps) {
  const pid = projectId.trim();
  const { loading, error, sendPayment, isConnected } = useHederaPayment({ network, projectId: pid });
  const t = useMemo(() => getThemeTokens(theme), [theme]);

  const disabled = loading || !pid || !receiverAccountId || !Number.isFinite(amount) || amount <= 0;
  const label = text ?? 'Pay with Hedera';
  const boxShadow = style?.boxShadow ?? t.shadow;
  const hoverShadow =
    style?.boxShadow !== undefined
      ? boxShadow
      : theme === 'dark'
        ? '0 14px 30px rgba(2, 6, 23, 0.6)'
        : '0 14px 30px rgba(15, 23, 42, 0.18)';

  const btnStyle: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    minWidth: 220,
    padding: '12px 18px',
    borderRadius: 999,
    border: `1px solid ${t.borderColor}`,
    background: t.background,
    color: t.textColor,
    fontFamily: '"Space Grotesk", "Segoe UI", sans-serif',
    fontSize: 14,
    fontWeight: 600,
    letterSpacing: '0.3px',
    boxShadow,
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.7 : 1,
    transition: 'transform 140ms ease, box-shadow 140ms ease, opacity 140ms ease',
    ...style,
  };

  const iconStyle: React.CSSProperties = {
    width: 22,
    height: 22,
    borderRadius: 11,
    background: t.accent,
    color: '#ffffff',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: 12,
    fontWeight: 700,
  };

  const badgeStyle: React.CSSProperties = {
    marginLeft: 8,
    padding: '2px 8px',
    borderRadius: 999,
    fontSize: 11,
    fontWeight: 600,
    background: t.badgeBg,
    color: t.badgeText,
    textTransform: 'uppercase',
    letterSpacing: '0.8px',
  };

  return (
    <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'stretch' }}>
      <button
        type="button"
        disabled={disabled}
        aria-busy={loading}
        style={btnStyle}
        onClick={async () => {
          if (disabled) return;
          try {
            const txId = await sendPayment({ receiverAccountId, amount, memo });
            onTransactionSuccess?.(txId);
          } catch (e) {
            onError?.(toMsg(e));
          }
        }}
        onMouseEnter={(e) => {
          if (!disabled) {
            e.currentTarget.style.transform = 'translateY(-1px)';
            e.currentTarget.style.boxShadow = hoverShadow;
          }
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.transform = 'translateY(0)';
          e.currentTarget.style.boxShadow = boxShadow;
        }}
      >
        <span style={iconStyle}>H</span>
        <span>{loading ? 'Processing…' : label}</span>
        {network === 'testnet' && <span style={badgeStyle}>Testnet</span>}
      </button>

      {!loading && (
        <div
          style={{
            marginTop: 8,
            fontSize: 12,
            color: t.subText,
            fontFamily: '"Space Grotesk", "Segoe UI", sans-serif',
          }}
        >
          {pid
            ? isConnected
              ? 'Wallet connected.'
              : 'Wallet will prompt to confirm the payment.'
            : 'WalletConnect project ID is required.'}
        </div>
      )}

      {error && (
        <div
          style={{
            marginTop: 10,
            fontSize: 12,
            color: t.errorText,
            fontFamily: '"Space Grotesk", "Segoe UI", sans-serif',
          }}
        >
          {error}
        </div>
      )}
    </div>
  );
}
