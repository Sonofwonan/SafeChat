import { useState } from 'react';
import { ArrowRight, MessageSquare, Moon, Sun } from 'lucide-react';
import { formatSafeNumber } from '../../shared/types';

interface HomePageProps {
  dark: boolean;
  initialTargetNumber?: string;
  lastSafeNumber?: string;
  onToggleDark: () => void;
  onCreateAccount: () => void;
  onSignIn: () => void;
}

const STEPS = [
  {
    number: '01',
    title: 'Build your profile',
    description:
      'Enter your name, location, date of birth, and an optional profile photo. Create a password to protect your account.',
  },
  {
    number: '02',
    title: 'Get your 9 digit SafeChat number',
    description:
      'SafeChat assigns a permanent private number for signing back in and sharing with people you want to message.',
  },
  {
    number: '03',
    title: 'Chat one-on-one',
    description:
      'Open a dedicated conversation window with anyone who shares their SafeChat number—no SIM card or email needed.',
  },
];

const FEATURES = [
  {
    title: 'Private 9 digit number',
    description:
      'Keep your real phone number to yourself. People reach you only through the SafeChat number you choose to share.',
  },
  {
    title: 'Direct messaging that feels familiar',
    description:
      'Full-screen chat list, search, message replies, reactions, typing status, and read receipts in one calm layout.',
  },
  {
    title: 'Photos, voice, and video calls',
    description:
      'Send compressed photos and place direct voice or video calls when typing is not enough.',
  },
  {
    title: 'Works in your browser',
    description:
      'Open SafeChat on desktop or mobile without app store installs. Switch between light and dark mode anytime.',
  },
];

export function HomePage({
  dark,
  initialTargetNumber = '',
  lastSafeNumber = '',
  onToggleDark,
  onCreateAccount,
  onSignIn,
}: HomePageProps) {
  const [heroError, setHeroError] = useState(false);

  return (
    <div className="flex min-h-dvh w-full flex-col bg-white text-[#0F172A] dark:bg-[#0B0E14] dark:text-[#F1F5F9]">
      {/* 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-30 w-full border-b border-[#E2E6EC] bg-white/95 backdrop-blur-sm dark:border-[#1E2430] dark:bg-[#0B0E14]/95">
        <div className="flex h-16 w-full items-center justify-between gap-8 px-5 sm:px-8 lg:px-12 xl:px-16">
          {/* Zone 1: Brand mark */}
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0084FF]"
            aria-label="SafeChat home"
          >
            <img
              src="/src/assets/images/safechat_logo_1797715603791.jpg"
              alt="SafeChat logo"
              referrerPolicy="no-referrer"
              className="h-8 w-8 rounded-[9px] object-cover shadow-xs"
            />
            <span className="font-display text-lg font-extrabold tracking-tight text-[#0F172A] dark:text-white">
              SafeChat
            </span>
          </button>

          {/* Zone 2: Clean text nav links */}
          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-7 text-sm font-medium text-[#475569] md:flex dark:text-[#94A3B8]"
          >
            <a
              href="#how-it-works"
              className="whitespace-nowrap shrink-0 transition-colors hover:text-[#0F172A] hover:underline hover:underline-offset-4 dark:hover:text-white"
            >
              How it works
            </a>
            <a
              href="#privacy"
              className="whitespace-nowrap shrink-0 transition-colors hover:text-[#0F172A] hover:underline hover:underline-offset-4 dark:hover:text-white"
            >
              Privacy
            </a>
            <a
              href="#features"
              className="whitespace-nowrap shrink-0 transition-colors hover:text-[#0F172A] hover:underline hover:underline-offset-4 dark:hover:text-white"
            >
              Features
            </a>
            <button
              type="button"
              onClick={onSignIn}
              className="whitespace-nowrap shrink-0 transition-colors hover:text-[#0F172A] hover:underline hover:underline-offset-4 dark:hover:text-white"
            >
              Sign in
            </button>
          </nav>

          {/* Zone 3: Single primary action */}
          <div className="flex shrink-0 items-center">
            <button
              type="button"
              onClick={onCreateAccount}
              className="min-h-[40px] whitespace-nowrap shrink-0 rounded-xl bg-[#0084FF] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#0073E0] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0084FF] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0B0E14]"
            >
              Create account
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Contextual invite line when opened via ?number= link */}
        {initialTargetNumber && (
          <div className="w-full border-b border-[#E2E6EC] bg-[#F8FAFC] dark:border-[#1E2430] dark:bg-[#111620]">
            <div className="flex w-full flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm sm:px-8 lg:px-12 xl:px-16">
              <p className="text-[#334155] dark:text-[#CBD5E1]">
                You were invited to message{' '}
                <span className="font-mono font-semibold tabular-nums text-[#0F172A] dark:text-white">
                  {formatSafeNumber(initialTargetNumber)}
                </span>
                .
              </p>
              <button
                type="button"
                onClick={lastSafeNumber ? onSignIn : onCreateAccount}
                className="font-semibold text-[#0084FF] transition-colors hover:text-[#0073E0]"
              >
                {lastSafeNumber ? 'Sign in to reply' : 'Create account to reply'}
              </button>
            </div>
          </div>
        )}

        {/* Hero Section */}
        <section className="flex min-h-[calc(100dvh-4rem)] w-full items-center px-5 py-10 sm:px-8 lg:px-12 lg:py-12 xl:px-16">
          <div className="grid w-full grid-cols-1 items-stretch gap-10 lg:grid-cols-12 lg:gap-12 xl:gap-16">
            <div className="flex flex-col justify-center lg:col-span-6">
              <p className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                Private one-on-one messaging
              </p>
              <h1 className="mt-3 text-balance font-display text-[clamp(2.25rem,4vw,3.5rem)] font-bold leading-[1.08] tracking-tight text-[#0F172A] dark:text-white">
                Message privately with your own SafeChat number.
              </h1>
              <p className="mt-5 max-w-[52ch] text-base leading-relaxed text-[#475569] dark:text-[#94A3B8]">
                Create a profile in a couple of minutes and receive a dedicated 9 digit number. Keep your real phone number and email private while staying connected with the people you trust.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={onCreateAccount}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#0084FF] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#0073E0] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0084FF] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0B0E14]"
                >
                  <span>Create account</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={onSignIn}
                  className="inline-flex min-h-[48px] items-center justify-center whitespace-nowrap rounded-xl px-4 py-3 text-sm font-semibold text-[#334155] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F172A] dark:text-[#CBD5E1] dark:hover:bg-[#161C28] dark:hover:text-white"
                >
                  Sign in with number
                </button>
              </div>

              <div className="mt-8 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
                <span>No SIM number required</span>
                <span aria-hidden="true">·</span>
                <span>Password protected account</span>
                <span aria-hidden="true">·</span>
                <span>Desktop and mobile</span>
              </div>
            </div>

            <div className="lg:col-span-6">
              {heroError ? (
                <div className="flex aspect-[4/3] w-full flex-col items-center justify-center rounded-2xl border border-[#E2E6EC] bg-[#F8FAFC] p-8 text-center lg:h-full dark:border-[#1E2430] dark:bg-[#111620]">
                  <MessageSquare className="h-10 w-10 text-[#0084FF]" />
                  <p className="mt-3 font-display text-base font-semibold text-[#0F172A] dark:text-white">
                    Calm, private messaging
                  </p>
                </div>
              ) : (
                <div className="overflow-hidden rounded-2xl bg-[#F1F5F9] lg:h-full dark:bg-[#111620]">
                  <img
                    src="/src/assets/images/safechat_home_hero_1797717166716.jpg"
                    alt="Smartphone resting on a sunlit oak desk showing a calm private chat"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroError(true)}
                    className="aspect-[4/3] w-full object-cover lg:h-full"
                  />
                </div>
              )}
            </div>
          </div>
        </section>

        {/* How it works: clean numbered editorial list */}
        <section
          id="how-it-works"
          className="border-t border-[#E2E6EC] bg-[#F8FAFC] dark:border-[#1E2430] dark:bg-[#0E131B]"
        >
          <div className="w-full px-5 py-16 sm:px-8 lg:px-12 lg:py-24 xl:px-16">
            <div className="max-w-xl">
              <p className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                How it works
              </p>
              <h2 className="mt-2 text-balance font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl dark:text-white">
                From setup to your first private chat in three steps.
              </h2>
            </div>

            <ol className="mt-10 divide-y divide-[#E2E6EC] border-y border-[#E2E6EC] dark:divide-[#1E2430] dark:border-[#1E2430]">
              {STEPS.map((step) => (
                <li
                  key={step.number}
                  className="grid grid-cols-1 gap-3 py-7 sm:grid-cols-12 sm:items-baseline sm:gap-6"
                >
                  <span className="font-mono text-sm font-semibold tabular-nums text-[#0084FF] sm:col-span-2">
                    {step.number}.
                  </span>
                  <h3 className="font-display text-lg font-semibold text-[#0F172A] sm:col-span-4 dark:text-white">
                    {step.title}
                  </h3>
                  <p className="text-sm leading-relaxed text-[#475569] sm:col-span-6 dark:text-[#94A3B8]">
                    {step.description}
                  </p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Privacy section: asymmetric two-column breakdown */}
        <section
          id="privacy"
          className="border-t border-[#E2E6EC] bg-white dark:border-[#1E2430] dark:bg-[#0B0E14]"
        >
          <div className="grid w-full grid-cols-1 gap-10 px-5 py-16 sm:px-8 lg:grid-cols-12 lg:gap-12 lg:px-12 lg:py-24 xl:px-16">
            <div className="lg:col-span-5">
              <p className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                Privacy by default
              </p>
              <h2 className="mt-2 text-balance font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl dark:text-white">
                You decide what others can see.
              </h2>
              <p className="mt-4 max-w-[46ch] text-sm leading-relaxed text-[#475569] dark:text-[#94A3B8]">
                Account details like your date of birth, country, and town stay locked to your own profile view. When someone looks up your SafeChat number, they only see the public essentials.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:col-span-7">
              <div className="border-t border-[#E2E6EC] pt-5 dark:border-[#1E2430]">
                <h3 className="font-display text-base font-semibold text-[#0F172A] dark:text-white">
                  Visible to people you chat with
                </h3>
                <ul className="mt-4 space-y-2.5 text-sm text-[#475569] dark:text-[#94A3B8]">
                  <li>Display name</li>
                  <li>Dedicated 9 digit SafeChat number</li>
                  <li>Profile photo or initials avatar</li>
                  <li>About line</li>
                </ul>
              </div>
              <div className="border-t border-[#E2E6EC] pt-5 dark:border-[#1E2430]">
                <h3 className="font-display text-base font-semibold text-[#0F172A] dark:text-white">
                  Kept private on your account
                </h3>
                <ul className="mt-4 space-y-2.5 text-sm text-[#475569] dark:text-[#94A3B8]">
                  <li>Full name</li>
                  <li>Date of birth</li>
                  <li>Country and town</li>
                  <li>Hashed password and session tokens</li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* Features: clean 2x2 hairline grid */}
        <section
          id="features"
          className="border-t border-[#E2E6EC] bg-[#F8FAFC] dark:border-[#1E2430] dark:bg-[#0E131B]"
        >
          <div className="w-full px-5 py-16 sm:px-8 lg:px-12 lg:py-24 xl:px-16">
            <div className="max-w-xl">
              <p className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                Features
              </p>
              <h2 className="mt-2 text-balance font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl dark:text-white">
                Built for everyday one-on-one conversations.
              </h2>
            </div>

            <div className="mt-10 grid grid-cols-1 gap-x-10 gap-y-8 sm:grid-cols-2">
              {FEATURES.map((item) => (
                <div
                  key={item.title}
                  className="border-t border-[#E2E6EC] pt-5 dark:border-[#1E2430]"
                >
                  <h3 className="font-display text-base font-semibold text-[#0F172A] dark:text-white">
                    {item.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#475569] dark:text-[#94A3B8]">
                    {item.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Final CTA */}
        <section className="border-t border-[#E2E6EC] bg-white dark:border-[#1E2430] dark:bg-[#0B0E14]">
          <div className="flex w-full flex-col items-start justify-between gap-6 px-5 py-16 sm:flex-row sm:items-center sm:px-8 lg:px-12 lg:py-20 xl:px-16">
            <div className="max-w-lg">
              <h2 className="text-balance font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl dark:text-white">
                Ready for your own SafeChat number?
              </h2>
              <p className="mt-2 text-sm text-[#475569] dark:text-[#94A3B8]">
                Set up your account in under two minutes or sign in with your existing number.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex min-h-[46px] items-center justify-center whitespace-nowrap rounded-xl border border-[#D8DEE8] px-5 text-sm font-semibold text-[#0F172A] transition-colors hover:bg-[#F8FAFC] dark:border-[#242C3A] dark:text-white dark:hover:bg-[#141A24]"
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={onCreateAccount}
                className="inline-flex min-h-[46px] items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#0084FF] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#0073E0]"
              >
                <span>Create account</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-[#E2E6EC] bg-[#F8FAFC] dark:border-[#1E2430] dark:bg-[#0E131B]">
        <div className="flex w-full flex-wrap items-center justify-between gap-4 px-5 py-8 text-sm text-[#64748B] sm:px-8 lg:px-12 xl:px-16 dark:text-[#94A3B8]">
          <div className="flex items-center gap-2.5">
            <img
              src="/src/assets/images/safechat_logo_1797715603791.jpg"
              alt="SafeChat logo"
              referrerPolicy="no-referrer"
              className="h-6 w-6 rounded-md object-cover"
            />
            <span className="font-display font-bold text-[#0F172A] dark:text-white">
              SafeChat
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-xs">Private messaging</span>
          </div>

          <div className="flex items-center gap-5 text-xs">
            <a
              href="#how-it-works"
              className="transition-colors hover:text-[#0F172A] dark:hover:text-white"
            >
              How it works
            </a>
            <a
              href="#privacy"
              className="transition-colors hover:text-[#0F172A] dark:hover:text-white"
            >
              Privacy
            </a>
            <button
              type="button"
              onClick={onToggleDark}
              aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              title={dark ? 'Light mode' : 'Dark mode'}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 font-medium text-[#475569] transition-colors hover:bg-[#E2E8F0]/70 hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E2430] dark:hover:text-white"
            >
              {dark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              <span>{dark ? 'Light' : 'Dark'}</span>
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
