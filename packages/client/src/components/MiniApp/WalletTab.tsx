import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext.js';
import { api } from '../../api.js';
import { SignInPromptCard } from '../SignInPromptCard.js';
import { buildExplorerTxUrl, connectBrowserEvmWallet } from '../../utils/walletPayments.js';
import {
  Wallet,
  ArrowUpRight,
  Clock,
  CheckCircle2,
  ShieldCheck,
  X,
  AlertCircle,
  ExternalLink,
} from 'lucide-react';

export const WalletTab: React.FC = () => {
  const { user, balance, refreshUser, loading: authLoading } = useAuth();
  const [showWithdrawModal, setShowWithdrawModal] = useState<boolean>(false);
  const [withdrawAmount, setWithdrawAmount] = useState<string>('');
  const [network, setNetwork] = useState<string>('TON');
  const [destinationAddress, setDestinationAddress] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [withdrawError, setWithdrawError] = useState<string | null>(null);
  const [withdrawSuccess, setWithdrawSuccess] = useState<string | null>(null);

  useEffect(() => {
    refreshUser();
  }, []);

  if (!authLoading && !user) {
    return (
      <SignInPromptCard
        title="Sign in to Access Wallet"
        description="Connect your Telegram account to view your earned USDT balance and withdraw to your TON or EVM wallet."
      />
    );
  }

  const handleWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    try {
      setSubmitting(true);
      setWithdrawError(null);
      const amount = parseFloat(withdrawAmount);

      if (isNaN(amount) || amount < 0.5) {
        throw new Error('Minimum withdrawal is 0.50 USDT');
      }

      const trimmedAddr = destinationAddress.trim();
      if (!trimmedAddr) {
        throw new Error('Please enter your wallet address');
      }

      const evmRegex = /^0x[a-fA-F0-9]{40}$/;
      const tonRegex = /^((EQ|UQ|kQ|0Q)[A-Za-z0-9_-]{46}|0:[a-fA-F0-9]{64})$/;

      if (network === 'ARBITRUM' && !evmRegex.test(trimmedAddr)) {
        throw new Error('Invalid Arbitrum address. Expected a 42-character 0x... EVM address.');
      }

      if (network === 'TON' && !tonRegex.test(trimmedAddr)) {
        throw new Error('Invalid TON address. Expected an EQ.../UQ... address (48 characters).');
      }

      const res = await api.requestWithdrawal({
        userId: user.id,
        amount,
        destinationAddress: trimmedAddr,
        network,
      });

      setWithdrawSuccess(res.message);
      await refreshUser();
      setTimeout(() => {
        setShowWithdrawModal(false);
        setWithdrawSuccess(null);
        setWithdrawAmount('');
        setDestinationAddress('');
      }, 1600);
    } catch (err: any) {
      setWithdrawError(err.message || 'Withdrawal failed');
    } finally {
      setSubmitting(false);
    }
  };

  const formatEntryType = (type: string) => {
    switch (type) {
      case 'REWARD_EARNED':
        return 'Quest reward credited';
      case 'REFERRAL_BONUS':
        return 'Referral bonus earned';
      case 'WITHDRAWAL_REQUESTED':
        return 'Withdrawal pending';
      case 'WITHDRAWAL_SETTLED':
        return 'Withdrawal paid';
      case 'REWARD_REVERSED':
        return 'Withdrawal returned';
      default:
        return type;
    }
  };

  const handleConnectEvmWallet = async () => {
    try {
      setWithdrawError(null);
      const addr = await connectBrowserEvmWallet();
      setDestinationAddress(addr);
    } catch (err: any) {
      setWithdrawError(err.message || 'Could not connect wallet');
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-display font-bold text-white tracking-[-0.03em]">Treasury Wallet</h2>
        <p className="text-[13px] text-slate-400 mt-0.5">Liquid USDT rewards and non-custodial payouts</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-stretch">
        {/* Left: Metallic Protocol Vault Card */}
        <div className="lg:col-span-5 p-5 sm:p-6 nq-vault-card rounded-2xl space-y-5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-slate-300">
            <span className="flex items-center gap-1.5 font-medium">
              <Wallet className="w-4 h-4 text-[#38BDF8]" />
              <span>Available Balance</span>
            </span>
            <span className="text-[11px] font-mono font-medium px-2 py-0.5 rounded-md nq-reward-pill">
              Non-Custodial
            </span>
          </div>

          <div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl sm:text-4xl font-display font-bold text-white tracking-[-0.03em] tabular-nums">
                ${balance?.available?.toFixed(2) ?? '0.00'}
              </span>
              <span className="text-xs font-mono font-semibold text-[#34F5BE]">USDT</span>
            </div>
            <p className="text-xs text-slate-400 mt-1.5">
              Lifetime earnings:{' '}
              <span className="text-slate-200 font-mono tabular-nums">
                ${balance?.totalEarnings?.toFixed(2) ?? '0.00'} USDT
              </span>
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-3 border-t border-white/[0.08]">
            <div className="p-3 nq-inset rounded-xl">
              <span className="text-[11px] text-slate-400 block">Pending Payout</span>
              <p className="text-sm font-display font-semibold text-amber-300 font-mono tabular-nums mt-0.5">
                ${balance?.pending?.toFixed(2) ?? '0.00'}
              </p>
            </div>
            <div className="p-3 nq-inset rounded-xl">
              <span className="text-[11px] text-slate-400 block">Settled</span>
              <p className="text-sm font-display font-semibold text-[#34F5BE] font-mono tabular-nums mt-0.5">
                ${balance?.withdrawn?.toFixed(2) ?? '0.00'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowWithdrawModal(true)}
            disabled={!balance || balance.available < 0.5}
            className="w-full py-3 px-4 nq-btn-mint disabled:opacity-40 font-semibold rounded-xl text-sm flex items-center justify-center gap-1.5 min-h-[46px]"
          >
            <span>Withdraw USDT</span>
            <ArrowUpRight className="w-4 h-4" />
          </button>
        </div>

        {/* Right: Transactions Ledger */}
        <div className="lg:col-span-7 p-5 nq-card rounded-2xl space-y-3.5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-display font-semibold text-white">Ledger Activity</h3>
            <span className="text-[11px] font-mono text-slate-400 tabular-nums">
              {balance?.ledgerEntries?.length ?? 0} entries
            </span>
          </div>

          {!balance?.ledgerEntries || balance.ledgerEntries.length === 0 ? (
            <div className="p-8 nq-inset rounded-xl text-center text-[13px] text-slate-500">
              No transactions yet. Complete a quest to earn USDT.
            </div>
          ) : (
            <div className="space-y-2">
              {balance.ledgerEntries.map((entry) => {
                const isCredit = entry.direction === 'CREDIT';
                const settledWd =
                  entry.type === 'WITHDRAWAL_SETTLED' && entry.referenceId
                    ? balance.withdrawals?.find((w) => `withdrawal_${w.id}` === entry.referenceId)
                    : undefined;
                const explorerUrl =
                  settledWd?.txHash ? buildExplorerTxUrl(settledWd.network, settledWd.txHash) : null;

                return (
                  <div
                    key={entry.id}
                    className="p-3.5 nq-inset rounded-xl flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border ${
                          isCredit
                            ? 'bg-[#20E3B2]/10 text-[#34F5BE] border-[#20E3B2]/25'
                            : 'bg-white/[0.04] text-slate-400 border-white/[0.08]'
                        }`}
                      >
                        {isCredit ? <CheckCircle2 className="w-4 h-4" /> : <Clock className="w-4 h-4" />}
                      </div>
                      <div className="min-w-0">
                        <p className="text-[13px] font-medium text-slate-100 truncate">
                          {formatEntryType(entry.type)}
                        </p>
                        <div className="flex items-center gap-2 text-[11px] text-slate-500">
                          <span className="truncate">{new Date(entry.timestamp).toLocaleString()}</span>
                          {explorerUrl && (
                            <a
                              href={explorerUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-0.5 text-[#38BDF8] hover:underline font-mono shrink-0"
                            >
                              <span>Tx</span>
                              <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="text-right font-mono tabular-nums shrink-0 text-[13px]">
                      <span className={`font-semibold ${isCredit ? 'text-[#34F5BE]' : 'text-slate-300'}`}>
                        {isCredit ? '+' : '-'}${entry.amount.toFixed(2)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Withdraw Modal */}
      {showWithdrawModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-md"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowWithdrawModal(false);
          }}
        >
          <div className="relative w-full max-w-md nq-card border-t sm:border border-white/[0.12] rounded-t-2xl rounded-b-none sm:rounded-2xl overflow-hidden p-5 sm:p-6 space-y-4 max-h-[92vh] overflow-y-auto pb-[max(1.5rem,env(safe-area-inset-bottom))]">
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3.5">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#38BDF8]" />
                <h3 className="text-base font-display font-semibold text-white">Withdraw USDT</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowWithdrawModal(false)}
                aria-label="Close withdraw modal"
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-white/[0.06]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {withdrawError && (
              <div className="p-3 bg-rose-500/10 border border-rose-500/25 rounded-xl flex items-center gap-2 text-[13px] text-rose-300">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{withdrawError}</span>
              </div>
            )}

            {withdrawSuccess && (
              <div className="p-3 bg-[#20E3B2]/10 border border-[#20E3B2]/25 rounded-xl flex items-center gap-2 text-[13px] text-[#34F5BE]">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{withdrawSuccess}</span>
              </div>
            )}

            <form onSubmit={handleWithdraw} className="space-y-4 text-[13px]">
              <div>
                <span className="block text-xs text-slate-400 mb-1.5 font-medium">Settlement Network</span>
                <div className="grid grid-cols-2 gap-2" role="group" aria-label="Settlement network">
                  {[
                    { id: 'TON', label: 'TON Network' },
                    { id: 'ARBITRUM', label: 'Arbitrum One' },
                  ].map((net) => (
                    <button
                      type="button"
                      key={net.id}
                      onClick={() => setNetwork(net.id)}
                      className={`py-2.5 px-3 rounded-xl border text-center font-medium transition min-h-[42px] text-xs ${
                        network === net.id
                          ? 'bg-[#2D8CFF]/15 text-white border-[#2D8CFF]/45 font-semibold'
                          : 'nq-inset text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {net.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex justify-between items-center text-xs text-slate-400 mb-1.5">
                  <label htmlFor="withdraw-amount" className="font-medium">
                    Amount (USDT)
                  </label>
                  <button
                    type="button"
                    onClick={() => setWithdrawAmount((balance?.available ?? 0).toFixed(2))}
                    className="font-mono text-[#38BDF8] hover:underline tabular-nums"
                  >
                    Max: ${balance?.available?.toFixed(2)}
                  </button>
                </div>
                <input
                  id="withdraw-amount"
                  name="withdrawAmount"
                  type="number"
                  step="0.01"
                  min="0.5"
                  max={balance?.available ?? 0}
                  value={withdrawAmount}
                  onChange={(e) => setWithdrawAmount(e.target.value)}
                  placeholder="0.50"
                  className="w-full nq-inset rounded-xl p-3 text-sm text-white font-mono tabular-nums placeholder-slate-600 focus:outline-none focus:border-[#38BDF8]"
                  required
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs text-slate-400 mb-1.5">
                  <label htmlFor="withdraw-address" className="font-medium">
                    Recipient Wallet Address
                  </label>
                  {network === 'ARBITRUM' && (
                    <button
                      type="button"
                      onClick={handleConnectEvmWallet}
                      className="text-[#38BDF8] hover:underline font-medium"
                    >
                      Use Connected Wallet
                    </button>
                  )}
                </div>
                <input
                  id="withdraw-address"
                  name="destinationAddress"
                  type="text"
                  value={destinationAddress}
                  onChange={(e) => setDestinationAddress(e.target.value)}
                  placeholder={network === 'TON' ? 'EQ... (TON Address)' : '0x... (Arbitrum Address)'}
                  className="w-full nq-inset rounded-xl p-3 text-xs text-white font-mono placeholder-slate-600 focus:outline-none focus:border-[#38BDF8]"
                  required
                />
              </div>

              <p className="text-xs text-slate-500">
                No withdrawal fees · Minimum 0.50 USDT · Settled directly on-chain.
              </p>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 nq-btn-mint disabled:opacity-50 font-semibold rounded-xl flex items-center justify-center min-h-[46px]"
              >
                {submitting ? 'Submitting...' : 'Submit Withdrawal'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
