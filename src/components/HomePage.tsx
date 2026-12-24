import { useState } from 'react';
import { ArrowRight, HeartHandshake, Lock, MessageSquare, Moon, ShieldCheck, Sun } from 'lucide-react';
import { formatSafeNumber } from '../../shared/types';

interface HomePageProps {
  dark: boolean;
  initialTargetNumber?: string;
  inviterName?: string;
  lastSafeNumber?: string;
  onToggleDark: () => void;
  onCreateAccount: () => void;
  onSignIn: () => void;
}

const PROMISES = [
  {
    icon: Lock,
    title: 'Your real details stay private',
    description:
      'Your real phone number, email address, full name, and date of birth are never displayed to contacts or exposed in public lookups.',
  },
  {
    icon: ShieldCheck,
    title: 'A free 9 digit SafeChat number',
    description:
      'Every account comes with its own dedicated 9 digit number at no cost, ready to share only with the people you want to hear from.',
  },
  {
    icon: HeartHandshake,
    title: 'Close to the people you love',
    description:
      'Keep everyday conversations going with family, friends, and trusted contacts through direct messages, photos, voice, and video calls.',
  },
];

const STEPS = [
  {
    number: '01',
    title: 'Create your private profile',
    description:
      'Set up your account in under two minutes with a display name, optional photo, and password. No real phone number or email address needed to start chatting.',
  },
  {
    number: '02',
    title: 'Claim your free 9 digit SafeChat number',
    description:
      'Receive a permanent, dedicated SafeChat number completely free. Use it to sign back in and hand it out only to the people you trust.',
  },
  {
    number: '03',
    title: 'Stay connected with peace of mind',
    description:
      'Message, send photos, and call the people you care about directly in your browser while your personal contact details stay strictly yours.',
  },
];

const PRIVACY_CONTROLS = [
  'Last seen & online visibility',
  'Profile photo & about line audience',
  'Status privacy',
  'Read receipts & typing indicators',
  'Default disappearing message timers (24h, 7d, 90d)',
  'Who can add you to groups or call you',
  'Silence unknown callers',
  'Number discovery, link previews & call IP protection',
];

const FEATURES = [
  {
    title: 'Free dedicated 9 digit number',
    description:
      'Get your SafeChat number free when you sign up. Share it with loved ones and trusted contacts without ever giving away your SIM number or personal email.',
  },
  {
    title: 'Calm, familiar messaging',
    description:
      'A focused chat experience with replies, reactions, search, typing status, and optional read receipts designed for real conversations without noise.',
  },
  {
    title: 'Photos, voice, and video calls',
    description:
      'Send photos and switch effortlessly to voice or video calls whenever a message is not enough to stay close.',
  },
  {
    title: 'Private on desktop and mobile',
    description:
      'Open SafeChat right in your browser with no app store downloads required. Switch between light and dark appearance anytime.',
  },
];

export function HomePage({
  dark,
  initialTargetNumber = '',
  inviterName = '',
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
        <div className="flex h-14 w-full items-center justify-between gap-3 px-3.5 sm:h-16 sm:gap-8 sm:px-8 lg:px-12 xl:px-16">
          {/* Zone 1: Brand mark */}
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0084FF]"
            aria-label="SafeChat home"
          >
            <img
              src="/safechat-logo.jpg"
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
              className="min-h-[36px] whitespace-nowrap shrink-0 rounded-xl bg-[#0084FF] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#0073E0] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0084FF] focus-visible:ring-offset-2 sm:min-h-[40px] sm:px-4 sm:py-2 sm:text-sm dark:focus-visible:ring-offset-[#0B0E14]"
            >
              Get free number
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Contextual invite banner when opened via ?ref= or ?number= link */}
        {initialTargetNumber && (
          <div className="w-full border-b border-[#0084FF]/20 bg-[#EFF6FF] dark:border-[#0084FF]/30 dark:bg-[#111D2E]">
            <div className="flex w-full flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm sm:px-8 lg:px-12 xl:px-16">
              <p className="text-[#1E293B] dark:text-[#E2E8F0]">
                {inviterName ? (
                  <>
                    <strong className="font-semibold text-[#0F172A] dark:text-white">{inviterName}</strong>{' '}
                    invited you to SafeChat (
                    <span className="font-mono font-semibold tabular-nums text-[#0084FF]">
                      {formatSafeNumber(initialTargetNumber)}
                    </span>
                    ). Claim your free 9-digit number to chat privately.
                  </>
                ) : (
                  <>
                    You were invited to message{' '}
                    <span className="font-mono font-semibold tabular-nums text-[#0F172A] dark:text-white">
                      {formatSafeNumber(initialTargetNumber)}
                    </span>
                    . Claim a free SafeChat number to reply privately.
                  </>
                )}
              </p>
              <button
                type="button"
                onClick={lastSafeNumber ? onSignIn : onCreateAccount}
                className="whitespace-nowrap shrink-0 rounded-lg bg-[#0084FF] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#0073E0]"
              >
                {lastSafeNumber ? 'Sign in to reply' : 'Get free number'}
              </button>
            </div>
          </div>
        )}

        {/* Hero Section */}
        <section className="flex min-h-[calc(100dvh-4rem)] w-full items-center px-5 py-10 sm:px-8 lg:px-12 lg:py-12 xl:px-16">
          <div className="grid w-full grid-cols-1 items-stretch gap-10 lg:grid-cols-12 lg:gap-12 xl:gap-16">
            <div className="flex flex-col justify-center lg:col-span-6">
              <p className="text-xs font-medium tracking-wide text-[#0084FF] dark:text-[#38BDF8]">
                Built purposely for privacy · Free 9 digit number
              </p>
              <h1 className="mt-3 text-balance font-display text-[clamp(2.25rem,4vw,3.5rem)] font-bold leading-[1.08] tracking-tight text-[#0F172A] dark:text-white">
                Stay close to the people you love without sharing your real number.
              </h1>
              <p className="mt-5 max-w-[56ch] text-base leading-relaxed text-[#475569] dark:text-[#94A3B8]">
                SafeChat is created specifically for privacy. Sign up in a couple of minutes to receive your own{' '}
                <strong className="font-semibold text-[#0F172A] dark:text-white">
                  free, dedicated 9 digit SafeChat number
                </strong>
                . Your real phone number, email address, and personal details stay completely private while you stay connected with all the people you trust and love.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={onCreateAccount}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-xl bg-[#0084FF] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#0073E0] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0084FF] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0B0E14]"
                >
                  <span>Get your free number</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={onSignIn}
                  className="inline-flex min-h-[48px] items-center justify-center whitespace-nowrap shrink-0 rounded-xl px-4 py-3 text-sm font-semibold text-[#334155] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F172A] dark:text-[#CBD5E1] dark:hover:bg-[#161C28] dark:hover:text-white"
                >
                  Sign in with number
                </button>
              </div>

              <div className="mt-7 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
                <span>Free 9 digit number</span>
                <span aria-hidden="true">·</span>
                <span>Phone &amp; email stay private</span>
                <span aria-hidden="true">·</span>
                <span>Private controls by default</span>
              </div>

              <div className="mt-8 grid grid-cols-1 gap-4 border-t border-[#E2E6EC] pt-6 sm:grid-cols-2 dark:border-[#1E2430]">
                <div>
                  <p className="text-xs font-semibold text-[#0F172A] dark:text-white">
                    Always private
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
                    Your real phone number, email, and personal details never leave your account.
                  </p>
                </div>
                <div>
                  <p className="text-xs font-semibold text-[#0F172A] dark:text-white">
                    Always free to claim
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
                    Sign up today and keep your dedicated SafeChat number free forever.
                  </p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6">
              {heroError ? (
                <div className="flex aspect-[4/3] w-full flex-col items-center justify-center rounded-2xl border border-[#E2E6EC] bg-[#F8FAFC] p-8 text-center lg:h-full dark:border-[#1E2430] dark:bg-[#111620]">
                  <MessageSquare className="h-10 w-10 text-[#0084FF]" />
                  <p className="mt-3 font-display text-base font-semibold text-[#0F172A] dark:text-white">
                    Private messaging with a free SafeChat number
                  </p>
                  <p className="mt-1 font-mono text-sm tabular-nums text-[#64748B] dark:text-[#94A3B8]">
                    482 910 357
                  </p>
                </div>
              ) : (
                <div className="relative overflow-hidden rounded-2xl bg-[#F1F5F9] lg:h-full dark:bg-[#111620]">
                  <img
                    src="/src/assets/images/safechat_home_hero_1797717166716.jpg"
                    alt="Smartphone resting on a sunlit oak desk showing a calm private chat"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroError(true)}
                    className="aspect-[4/3] w-full object-cover lg:h-full"
                  />
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0B0E14]/85 via-[#0B0E14]/45 to-transparent p-6 pt-16 text-white">
                    <p className="text-xs font-medium text-white/80">
                      Example private SafeChat number
                    </p>
                    <p className="mt-1 font-mono text-2xl font-semibold tracking-wider tabular-nums text-white sm:text-3xl">
                      482 910 357
                    </p>
                    <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-white/85">
                      Free when you sign up. Share this number with the people you trust and keep your real phone number and email to yourself.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Privacy Promise Strip */}
        <section className="border-t border-[#E2E6EC] bg-white dark:border-[#1E2430] dark:bg-[#0B0E14]">
          <div className="grid w-full grid-cols-1 divide-y divide-[#E2E6EC] px-5 sm:px-8 lg:grid-cols-3 lg:divide-x lg:divide-y-0 lg:px-12 xl:px-16 dark:divide-[#1E2430]">
            {PROMISES.map(({ icon: Icon, title, description }) => (
              <div
                key={title}
                className="py-10 lg:px-8 lg:first:pl-0 lg:last:pr-0"
              >
                <div className="flex items-center gap-2.5 text-[#0F172A] dark:text-white">
                  <Icon className="h-4.5 w-4.5 shrink-0 text-[#0084FF]" />
                  <h2 className="font-display text-base font-semibold tracking-tight">
                    {title}
                  </h2>
                </div>
                <p className="mt-2.5 max-w-[38ch] text-sm leading-relaxed text-[#475569] dark:text-[#94A3B8]">
                  {description}
                </p>
              </div>
            ))}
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
                Claim your free SafeChat number in three simple steps.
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

        {/* Privacy section: asymmetric two-column breakdown + real privacy controls */}
        <section
          id="privacy"
          className="border-t border-[#E2E6EC] bg-white dark:border-[#1E2430] dark:bg-[#0B0E14]"
        >
          <div className="w-full px-5 py-16 sm:px-8 lg:px-12 lg:py-24 xl:px-16">
            <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:gap-12">
              <div className="lg:col-span-5">
                <p className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                  Privacy by purpose
                </p>
                <h2 className="mt-2 text-balance font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl dark:text-white">
                  Built so your personal life stays yours.
                </h2>
                <p className="mt-4 max-w-[48ch] text-sm leading-relaxed text-[#475569] dark:text-[#94A3B8]">
                  SafeChat separates who you are from how people reach you. Your real phone number, email address, and personal account details stay locked away, while your free SafeChat number keeps you reachable to the people you love and trust.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:col-span-7">
                <div className="border-t border-[#E2E6EC] pt-5 dark:border-[#1E2430]">
                  <h3 className="font-display text-base font-semibold text-[#0F172A] dark:text-white">
                    Visible to people you chat with
                  </h3>
                  <ul className="mt-4 space-y-2.5 text-sm text-[#475569] dark:text-[#94A3B8]">
                    <li>Display name</li>
                    <li>Free 9 digit SafeChat number</li>
                    <li>Profile photo (if you choose to share it)</li>
                    <li>About line (controlled by your privacy settings)</li>
                  </ul>
                </div>
                <div className="border-t border-[#E2E6EC] pt-5 dark:border-[#1E2430]">
                  <h3 className="font-display text-base font-semibold text-[#0F172A] dark:text-white">
                    Kept completely private
                  </h3>
                  <ul className="mt-4 space-y-2.5 text-sm text-[#475569] dark:text-[#94A3B8]">
                    <li>Real phone number</li>
                    <li>Personal email address</li>
                    <li>Full name, date of birth, country &amp; town</li>
                    <li>Hashed password and session credentials</li>
                  </ul>
                </div>
              </div>
            </div>

            <div className="mt-14 border-t border-[#E2E6EC] pt-8 dark:border-[#1E2430]">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-baseline sm:justify-between">
                <h3 className="font-display text-base font-semibold text-[#0F172A] dark:text-white">
                  Privacy controls built into your account
                </h3>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                  Adjust anytime in Account Settings → Privacy
                </p>
              </div>
              <ul className="mt-6 grid grid-cols-1 gap-x-8 gap-y-3 text-sm text-[#475569] sm:grid-cols-2 lg:grid-cols-4 dark:text-[#94A3B8]">
                {PRIVACY_CONTROLS.map((control) => (
                  <li key={control} className="border-b border-[#E2E6EC]/70 pb-3 dark:border-[#1E2430]">
                    {control}
                  </li>
                ))}
              </ul>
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
                Everything you need to stay connected and nothing that compromises your privacy.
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
            <div className="max-w-xl">
              <p className="text-xs font-medium text-[#0084FF] dark:text-[#38BDF8]">
                Free 9 digit SafeChat number
              </p>
              <h2 className="mt-2 text-balance font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl dark:text-white">
                Sign up and get your free SafeChat number today.
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[#475569] dark:text-[#94A3B8]">
                Keep your real phone number, email, and personal details strictly private while staying connected with the people you trust and love.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex min-h-[46px] items-center justify-center whitespace-nowrap shrink-0 rounded-xl border border-[#D8DEE8] px-5 text-sm font-semibold text-[#0F172A] transition-colors hover:bg-[#F8FAFC] dark:border-[#242C3A] dark:text-white dark:hover:bg-[#141A24]"
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={onCreateAccount}
                className="inline-flex min-h-[46px] items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-xl bg-[#0084FF] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#0073E0]"
              >
                <span>Get free number</span>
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
              src="/safechat-logo.jpg"
              alt="SafeChat logo"
              referrerPolicy="no-referrer"
              className="h-6 w-6 rounded-md object-cover"
            />
            <span className="font-display font-bold text-[#0F172A] dark:text-white">
              SafeChat
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-xs">Private messaging · Free 9 digit number</span>
          </div>

          <div className="flex items-center gap-5 text-xs">
            <a
              href="#how-it-works"
              className="whitespace-nowrap transition-colors hover:text-[#0F172A] dark:hover:text-white"
            >
              How it works
            </a>
            <a
              href="#privacy"
              className="whitespace-nowrap transition-colors hover:text-[#0F172A] dark:hover:text-white"
            >
              Privacy
            </a>
            <a
              href="#features"
              className="whitespace-nowrap transition-colors hover:text-[#0F172A] dark:hover:text-white"
            >
              Features
            </a>
            <button
              type="button"
              onClick={onToggleDark}
              aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              title={dark ? 'Light mode' : 'Dark mode'}
              className="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 font-medium text-[#475569] transition-colors hover:bg-[#E2E8F0]/70 hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E2430] dark:hover:text-white"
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
