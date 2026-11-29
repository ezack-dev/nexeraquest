import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext.js';
import { AlertCircle, KeyRound } from 'lucide-react';

interface AdminPasscodeFormProps {
  onSuccess?: () => void;
}

export const AdminPasscodeForm: React.FC<AdminPasscodeFormProps> = ({ onSuccess }) => {
  const { loginWithAdminPasscode } = useAuth();
  const [passcode, setPasscode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passcode.trim()) return;
    try {
      setSubmitting(true);
      setError(null);
      await loginWithAdminPasscode(passcode);
      setPasscode('');
      onSuccess?.();
    } catch (err: any) {
      setError(err.message || 'Admin passcode authentication failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-2.5">
      {error && (
        <div className="p-2.5 bg-rose-500/10 border border-rose-500/25 rounded-xl flex items-center gap-2 text-xs text-rose-300">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      <label htmlFor="admin-passcode-input" className="block text-xs font-medium text-zinc-300">
        Admin Operator Passcode
      </label>
      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <KeyRound className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            id="admin-passcode-input"
            type="password"
            required
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
            placeholder="Enter ADMIN_PASSCODE..."
            className="w-full bg-[#0E1015] border border-white/[0.08] rounded-xl pl-8 pr-3 py-2 text-[13px] text-white placeholder-zinc-600 focus:outline-none focus:border-[#3390EC]"
          />
        </div>
        <button
          type="submit"
          disabled={submitting}
          className="px-4 py-2 bg-white hover:bg-zinc-200 disabled:opacity-50 text-zinc-950 rounded-xl text-xs font-semibold shrink-0 min-h-[38px]"
        >
          {submitting ? '...' : 'Unlock'}
        </button>
      </div>
    </form>
  );
};
