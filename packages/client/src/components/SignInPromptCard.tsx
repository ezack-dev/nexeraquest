import React from 'react';
import { useAuth } from '../context/AuthContext.js';
import { LogIn, ShieldCheck } from 'lucide-react';

interface SignInPromptCardProps {
  title?: string;
  description: string;
}

export const SignInPromptCard: React.FC<SignInPromptCardProps> = ({
  title = 'Sign in Required',
  description,
}) => {
  const { setShowLoginModal } = useAuth();

  return (
    <div className="max-w-md mx-auto p-7 nq-vault-card rounded-2xl text-center space-y-4">
      <div className="w-12 h-12 rounded-2xl bg-[#2D8CFF]/15 border border-[#2D8CFF]/30 text-[#38BDF8] mx-auto flex items-center justify-center">
        <ShieldCheck className="w-6 h-6" />
      </div>
      <div className="space-y-1.5">
        <h3 className="text-base font-display font-semibold text-white">{title}</h3>
        <p className="text-xs text-slate-400 max-w-xs mx-auto leading-relaxed">{description}</p>
      </div>
      <button
        type="button"
        onClick={() => setShowLoginModal(true)}
        className="px-5 py-2.5 nq-btn-primary rounded-xl text-xs font-semibold inline-flex items-center gap-2 min-h-[42px]"
      >
        <LogIn className="w-4 h-4" />
        <span>Sign in with Telegram</span>
      </button>
    </div>
  );
};
