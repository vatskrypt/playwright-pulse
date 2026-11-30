import React, { useEffect, useState } from 'react';
import {
  X,
  Copy,
  Check,
  KeyRound,
  ExternalLink,
  Terminal,
  ShieldCheck,
  AlertCircle,
  Play,
  Flame,
} from 'lucide-react';

interface SaveAuthGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveAuth: () => void;
  isRunning?: boolean;
}

export const SaveAuthGuideModal: React.FC<SaveAuthGuideModalProps> = ({
  isOpen,
  onClose,
  onSaveAuth,
  isRunning = false,
}) => {
  const [shellType, setShellType] = useState<'cmd' | 'powershell'>('cmd');
  const [copied, setCopied] = useState<boolean>(false);
  const [cdpReady, setCdpReady] = useState<boolean | null>(null);
  const [launching, setLaunching] = useState<boolean>(false);
  const [launchMsg, setLaunchMsg] = useState<string | null>(null);

  const cmdCommand = 'chrome.exe --remote-debugging-port=9222 --user-data-dir="%TEMP%\\chrome-auth-profile"';
  const psCommand = 'Start-Process chrome.exe -ArgumentList \'--remote-debugging-port=9222\', "--user-data-dir=$env:TEMP\\chrome-auth-profile"';
  const activeCommand = shellType === 'cmd' ? cmdCommand : psCommand;

  // Poll for live Chrome CDP connection on port 9222
  useEffect(() => {
    if (!isOpen) return;

    let mounted = true;
    const checkCdp = async () => {
      try {
        const res = await fetch('/api/test-runner/cdp-check', { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          if (mounted) setCdpReady(Boolean(data.ready));
        }
      } catch {
        if (mounted) setCdpReady(false);
      }
    };

    void checkCdp();
    const interval = setInterval(checkCdp, 1500);
    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeCommand);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // Fallback
    }
  };

  const handleLaunchChrome = async () => {
    setLaunching(true);
    setLaunchMsg(null);
    try {
      const res = await fetch('/api/test-runner/launch-chrome', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        setLaunchMsg('Chrome launched! Log in on the window that opened.');
      } else {
        setLaunchMsg('Could not auto-launch. Please copy the command below and run it in CMD.');
      }
    } catch {
      setLaunchMsg('Could not auto-launch. Please copy the command below and run it in CMD.');
    } finally {
      setLaunching(false);
    }
  };

  return (
    <div className="fixed inset-0 z-60 flex items-center justify-center p-3 sm:p-6 bg-slate-900/80 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-xl flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-orange-600 text-white">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Save Authentication Session via Chrome
                </h3>
                {cdpReady === true ? (
                  <span className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    CDP 9222 Ready
                  </span>
                ) : (
                  <span className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono text-slate-600 bg-slate-200 dark:bg-slate-800 dark:text-slate-400">
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                    Waiting for Port 9222
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500">
                Log into VestMind manually in a remote-debugged Chrome, then export your session
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 space-y-5 text-xs text-slate-700 dark:text-slate-300 max-h-[75vh] overflow-y-auto">
          {/* Security explanation banner */}
          <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800 flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
            <div className="space-y-1 text-sky-900 dark:text-sky-200 text-[11px] leading-relaxed">
              <span className="font-semibold">Why this manual step?</span> Google Sign-In strictly blocks automated browsers for security. Running Chrome with port 9222 allows you to authenticate safely with your Google account, and export the resulting session to <code className="font-mono text-[10px] px-1 py-0.5 bg-sky-100 dark:bg-sky-900 rounded">.auth/vest.json</code>.
            </div>
          </div>

          {/* Step 1: Copy Command and Run */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5 text-xs">
                <span className="w-5 h-5 rounded-full bg-orange-100 dark:bg-orange-950/80 text-orange-600 dark:text-orange-400 flex items-center justify-center text-[11px] font-mono">1</span>
                <span>Open Chrome with Port 9222</span>
              </span>
              <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg text-[10px] font-mono">
                <button
                  type="button"
                  onClick={() => setShellType('cmd')}
                  className={`px-2 py-0.5 rounded transition-colors ${
                    shellType === 'cmd'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-bold shadow-xs'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  CMD
                </button>
                <button
                  type="button"
                  onClick={() => setShellType('powershell')}
                  className={`px-2 py-0.5 rounded transition-colors ${
                    shellType === 'powershell'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-bold shadow-xs'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  PowerShell
                </button>
              </div>
            </div>

            <p className="text-slate-500 text-[11px]">
              Copy the command below, open your {shellType === 'cmd' ? 'Command Prompt (CMD)' : 'PowerShell'}, and press Enter:
            </p>

            <div className="relative rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-900 dark:bg-black p-3 font-mono text-[11px] text-slate-100 flex items-center justify-between gap-3 group">
              <div className="overflow-x-auto whitespace-pre pr-2 selection:bg-orange-500 selection:text-white">
                <span className="text-slate-500 select-none mr-2">&gt;</span>
                {activeCommand}
              </div>
              <button
                type="button"
                onClick={handleCopy}
                className={`shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  copied
                    ? 'bg-emerald-600 text-white'
                    : 'bg-orange-600 hover:bg-orange-500 text-white shadow-xs'
                }`}
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied!' : 'Copy'}</span>
              </button>
            </div>

            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={handleLaunchChrome}
                disabled={launching}
                className="text-[11px] text-orange-600 dark:text-orange-400 hover:underline flex items-center gap-1 font-medium disabled:opacity-50"
              >
                <Terminal className="w-3.5 h-3.5" />
                <span>{launching ? 'Launching Chrome…' : 'Or click to attempt auto-launch'}</span>
              </button>
              {launchMsg && (
                <span className="text-[10px] text-slate-500 italic">{launchMsg}</span>
              )}
            </div>
          </div>

          {/* Step 2: Log into VestMind */}
          <div className="space-y-1.5">
            <span className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5 text-xs">
              <span className="w-5 h-5 rounded-full bg-orange-100 dark:bg-orange-950/80 text-orange-600 dark:text-orange-400 flex items-center justify-center text-[11px] font-mono">2</span>
              <span>Log In with Google</span>
            </span>
            <p className="text-slate-500 text-[11px] pl-6.5">
              In that new Chrome window, open{' '}
              <a
                href="https://vestmind.in"
                target="_blank"
                rel="noreferrer"
                className="text-orange-600 dark:text-orange-400 underline inline-flex items-center gap-0.5 font-semibold"
              >
                <span>vestmind.in</span>
                <ExternalLink className="w-3 h-3" />
              </a>{' '}
              and sign into your account.
            </p>
          </div>

          {/* Step 3: Save Session */}
          <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <span className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5 text-xs">
              <span className="w-5 h-5 rounded-full bg-orange-100 dark:bg-orange-950/80 text-orange-600 dark:text-orange-400 flex items-center justify-center text-[11px] font-mono">3</span>
              <span>Save and Export State</span>
            </span>
            <p className="text-slate-500 text-[11px] pl-6.5">
              Once logged in, click below to extract the session tokens (capturing <code className="font-mono text-[10px] px-1 py-0.5 bg-slate-100 dark:bg-slate-800 rounded">portfolioPulseToken</code> and <code className="font-mono text-[10px] px-1 py-0.5 bg-slate-100 dark:bg-slate-800 rounded">vestmindSSOToken</code>) into{' '}
              <code className="font-mono text-[10px] px-1 py-0.5 bg-slate-100 dark:bg-slate-800 rounded">
                .auth/vest.json
              </code>
              :
            </p>

            <div className="pl-6.5 pt-1">
              <button
                type="button"
                disabled={isRunning}
                onClick={() => {
                  onSaveAuth();
                  onClose();
                }}
                className="flex items-center gap-2 px-4 py-2 text-xs font-bold text-white bg-orange-600 hover:bg-orange-700 disabled:opacity-50 rounded-xl shadow-md transition-all hover:shadow-lg"
              >
                <KeyRound className="w-4 h-4" />
                <span>Save Auth State (.auth/vest.json)</span>
              </button>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500">
          <span>You only need to do this once every few days.</span>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1 rounded-lg text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};
