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
    <div className="p-7 bg-[#13151B] border border-white/[0.08] rounded-2xl text-center space-y-3.5">
      <div className="w-11 h-11 rounded-xl bg-[#3390EC]/10 border border-[#3390EC]/25 text-[#3390EC] mx-auto flex items-center justify-center">
        <ShieldCheck className="w-5 h-5" />
      </div>
      <div className="space-y-1">
        <h3 className="text-sm font-semibold text-white">{title}</h3>
        <p className="text-xs text-zinc-400 max-w-xs mx-auto leading-relaxed">{description}</p>
      </div>
      <button
        type="button"
        onClick={() => setShowLoginModal(true)}
        className="px-4 py-2.5 bg-[#3390EC] hover:bg-[#2481CC] text-white rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition min-h-[40px]"
      >
        <LogIn className="w-3.5 h-3.5" />
        <span>Sign in with Telegram</span>
      </button>
    </div>
  );
};
