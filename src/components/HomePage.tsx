import { useState } from 'react';
import { ArrowRight, MessageSquare, Moon, Sun } from 'lucide-react';
import { formatSafeNumber } from '../../shared/types';
import heroChattingImage from '../assets/images/home_hero_chatting.webp';
import happyWomanImage from '../assets/images/home_happy_woman_phone.webp';
import oldManChatImage from '../assets/images/home_old_man_smiling_chat.webp';
import videoCallGardenImage from '../assets/images/home_old_man_video_call.webp';
import privateDeskImage from '../assets/images/safechat_home_hero_1797717166716.webp';

interface HomePageProps {
  dark: boolean;
  initialTargetNumber?: string;
  inviterName?: string;
  lastSafeNumber?: string;
  onToggleDark: () => void;
  onCreateAccount: () => void;
  onSignIn: () => void;
}

const MOMENTS = [
  {
    key: 'woman',
    src: happyWomanImage,
    alt: 'Happy woman smiling warmly while chatting on her phone by a bright kitchen window',
    title: 'Private by default',
    caption: 'Share your 9-digit number, not your SIM.',
  },
  {
    key: 'senior',
    src: oldManChatImage,
    alt: 'Happy older man wearing glasses smiling as he sends a message on his phone in a sunlit room',
    title: 'Simple for everyone',
    caption: 'Clear chats, zero clutter.',
  },
  {
    key: 'garden',
    src: videoCallGardenImage,
    alt: 'Cheerful older man and smiling woman laughing together on a video call in a sunlit garden',
    title: 'Voice, video & photos',
    caption: 'See the smiles up close.',
  },
];

const STEPS = [
  { number: '01', title: 'Create a profile', line: 'Display name and password only.' },
  { number: '02', title: 'Get a free number', line: 'Your private 9-digit SafeChat number.' },
  { number: '03', title: 'Start chatting', line: 'Message and call people you trust.' },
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
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  function markFailed(key: string) {
    setFailedImages((prev) => ({ ...prev, [key]: true }));
  }

  return (
    <div className="sc-canvas flex min-h-dvh w-full flex-col">
      {/* 3-Zone Top Navigation Bar */}
      <header className="sc-surface-header sc-border sticky top-0 z-30 w-full border-b backdrop-blur-sm">
        <div className="flex h-14 w-full items-center justify-between gap-3 px-3.5 sm:h-16 sm:gap-8 sm:px-8 lg:px-12 xl:px-16">
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sc-accent)]"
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

          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-7 text-sm font-medium text-[#475569] md:flex dark:text-[#94A3B8]"
          >
            <a
              href="#features"
              className="whitespace-nowrap shrink-0 transition-colors hover:text-[#0F172A] hover:underline hover:underline-offset-4 dark:hover:text-white"
            >
              Moments
            </a>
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
            <button
              type="button"
              onClick={onSignIn}
              className="whitespace-nowrap shrink-0 transition-colors hover:text-[#0F172A] hover:underline hover:underline-offset-4 dark:hover:text-white"
            >
              Sign in
            </button>
          </nav>

          <div className="flex shrink-0 items-center">
            <button
              type="button"
              onClick={onCreateAccount}
              className="sc-accent-bg min-h-[36px] whitespace-nowrap shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 sm:min-h-[40px] sm:px-4 sm:py-2 sm:text-sm dark:focus-visible:ring-offset-[#0B0E14]"
            >
              Get free number
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Contextual invite banner */}
        {initialTargetNumber && (
          <div className="w-full border-b border-[var(--sc-accent)]/20 bg-[#EFF6FF] dark:border-[var(--sc-accent)]/30 dark:bg-[#111D2E]">
            <div className="flex w-full flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm sm:px-8 lg:px-12 xl:px-16">
              <p className="text-[#1E293B] dark:text-[#E2E8F0]">
                {inviterName ? (
                  <>
                    <strong className="font-semibold text-[#0F172A] dark:text-white">{inviterName}</strong>{' '}
                    invited you (
                    <span className="font-mono font-semibold tabular-nums text-[var(--sc-accent)]">
                      {formatSafeNumber(initialTargetNumber)}
                    </span>
                    ).
                  </>
                ) : (
                  <>
                    Invited to message{' '}
                    <span className="font-mono font-semibold tabular-nums text-[#0F172A] dark:text-white">
                      {formatSafeNumber(initialTargetNumber)}
                    </span>
                    .
                  </>
                )}
              </p>
              <button
                type="button"
                onClick={lastSafeNumber ? onSignIn : onCreateAccount}
                className="whitespace-nowrap shrink-0 rounded-lg bg-[var(--sc-accent)] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[var(--sc-accent-hover)]"
              >
                {lastSafeNumber ? 'Sign in to reply' : 'Get free number'}
              </button>
            </div>
          </div>
        )}

        {/* Hero Section */}
        <section className="flex w-full items-center px-5 py-10 sm:px-8 lg:min-h-[calc(100dvh-4rem)] lg:px-12 lg:py-12 xl:px-16">
          <div className="grid w-full grid-cols-1 items-stretch gap-8 lg:grid-cols-12 lg:gap-12 xl:gap-16">
            <div className="flex flex-col justify-center lg:col-span-5">
              <p className="sc-accent-text text-xs font-medium tracking-wide">
                Private chat · Free 9-digit number
              </p>
              <h1 className="mt-3 text-balance font-display text-[clamp(2.35rem,4.2vw,3.75rem)] font-bold leading-[1.06] tracking-tight text-[#0F172A] dark:text-white">
                Close to family. Private by design.
              </h1>
              <p className="mt-4 max-w-[38ch] text-base leading-relaxed text-[#475569] dark:text-[#94A3B8]">
                Chat, share photos, and call with a free SafeChat number. Keep your real phone and email private.
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={onCreateAccount}
                  className="sc-accent-bg inline-flex min-h-[48px] items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-xl px-6 py-3 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0B0E14]"
                >
                  <span>Get free number</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={onSignIn}
                  className="inline-flex min-h-[48px] items-center justify-center whitespace-nowrap shrink-0 rounded-xl px-4 py-3 text-sm font-semibold text-[#334155] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F172A] dark:text-[#CBD5E1] dark:hover:bg-[#161C28] dark:hover:text-white"
                >
                  Sign in
                </button>
              </div>
            </div>

            <div className="lg:col-span-7">
              {failedImages.hero ? (
                <div className="flex aspect-[4/3] w-full flex-col items-center justify-center rounded-2xl border border-[#E2E6EC] bg-[#F8FAFC] p-8 text-center lg:h-full dark:border-[#1E2430] dark:bg-[#111620]">
                  <MessageSquare className="h-10 w-10 text-[var(--sc-accent)]" />
                  <p className="mt-3 font-mono text-lg font-semibold tabular-nums text-[#0F172A] dark:text-white">
                    482 910 357
                  </p>
                </div>
              ) : (
                <div className="relative overflow-hidden rounded-2xl bg-[#F1F5F9] lg:h-full dark:bg-[#111620]">
                  <img
                    src={heroChattingImage}
                    alt="Happy woman and smiling older man laughing together while chatting on a smartphone"
                    referrerPolicy="no-referrer"
                    onError={() => markFailed('hero')}
                    className="aspect-[4/3] w-full object-cover object-[center_20%] lg:h-full lg:min-h-[460px]"
                  />
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0B0E14]/80 via-[#0B0E14]/35 to-transparent p-6 pt-16 text-white">
                    <p className="text-xs font-medium text-white/85">Your private SafeChat number</p>
                    <p className="mt-0.5 font-mono text-2xl font-semibold tracking-wider tabular-nums text-white sm:text-3xl">
                      482 910 357
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Visual Moments Gallery */}
        <section
          id="features"
          className="border-t border-[#E2E6EC] bg-white dark:border-[#1E2430] dark:bg-[#0B0E14]"
        >
          <div className="w-full px-5 py-14 sm:px-8 lg:px-12 lg:py-20 xl:px-16">
            <h2 className="text-balance font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl dark:text-white">
              Made for happy, everyday chats.
            </h2>

            <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-3">
              {MOMENTS.map((item) => (
                <figure key={item.key} className="group flex flex-col">
                  {failedImages[item.key] ? (
                    <div className="flex aspect-[4/3] w-full items-center justify-center rounded-2xl border border-[#E2E6EC] bg-[#F8FAFC] dark:border-[#1E2430] dark:bg-[#111620]">
                      <MessageSquare className="h-8 w-8 text-[var(--sc-accent)]" />
                    </div>
                  ) : (
                    <div className="overflow-hidden rounded-2xl bg-[#F1F5F9] dark:bg-[#111620]">
                      <img
                        src={item.src}
                        alt={item.alt}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={() => markFailed(item.key)}
                        className="aspect-[4/3] w-full object-cover object-[center_20%] transition-transform duration-300 ease-out group-hover:scale-[1.02]"
                      />
                    </div>
                  )}
                  <figcaption className="mt-3.5">
                    <h3 className="font-display text-base font-semibold text-[#0F172A] dark:text-white">
                      {item.title}
                    </h3>
                    <p className="mt-0.5 text-sm text-[#475569] dark:text-[#94A3B8]">
                      {item.caption}
                    </p>
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>

        {/* How it works — crisp 3-step strip */}
        <section
          id="how-it-works"
          className="border-t border-[#E2E6EC] bg-[#F8FAFC] dark:border-[#1E2430] dark:bg-[#0E131B]"
        >
          <div className="w-full px-5 py-14 sm:px-8 lg:px-12 lg:py-20 xl:px-16">
            <h2 className="text-balance font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl dark:text-white">
              Ready in three steps.
            </h2>

            <ol className="mt-8 divide-y divide-[#E2E6EC] border-y border-[#E2E6EC] dark:divide-[#1E2430] dark:border-[#1E2430]">
              {STEPS.map((step) => (
                <li
                  key={step.number}
                  className="grid grid-cols-1 gap-1.5 py-5 sm:grid-cols-12 sm:items-baseline sm:gap-6"
                >
                  <span className="font-mono text-sm font-semibold tabular-nums text-[var(--sc-accent)] sm:col-span-2">
                    {step.number}.
                  </span>
                  <h3 className="font-display text-base font-semibold text-[#0F172A] sm:col-span-4 dark:text-white">
                    {step.title}
                  </h3>
                  <p className="text-sm text-[#475569] sm:col-span-6 dark:text-[#94A3B8]">
                    {step.line}
                  </p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Privacy visual split — minimal text */}
        <section
          id="privacy"
          className="border-t border-[#E2E6EC] bg-white dark:border-[#1E2430] dark:bg-[#0B0E14]"
        >
          <div className="grid w-full grid-cols-1 items-center gap-10 px-5 py-14 sm:px-8 lg:grid-cols-12 lg:gap-12 lg:px-12 lg:py-20 xl:px-16">
            <div className="lg:col-span-6">
              {failedImages.desk ? (
                <div className="flex aspect-[4/3] w-full items-center justify-center rounded-2xl border border-[#E2E6EC] bg-[#F8FAFC] dark:border-[#1E2430] dark:bg-[#111620]">
                  <MessageSquare className="h-9 w-9 text-[var(--sc-accent)]" />
                </div>
              ) : (
                <div className="overflow-hidden rounded-2xl bg-[#F1F5F9] dark:bg-[#111620]">
                  <img
                    src={privateDeskImage}
                    alt="Smartphone on a sunlit wooden desk displaying a calm private conversation"
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={() => markFailed('desk')}
                    className="aspect-[4/3] w-full object-cover"
                  />
                </div>
              )}
            </div>

            <div className="lg:col-span-6">
              <h2 className="text-balance font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl dark:text-white">
                Your personal details stay yours.
              </h2>

              <div className="mt-7 grid grid-cols-1 gap-6 sm:grid-cols-2">
                <div className="border-t border-[#E2E6EC] pt-4 dark:border-[#1E2430]">
                  <h3 className="font-display text-sm font-semibold text-[#0F172A] dark:text-white">
                    Others see
                  </h3>
                  <ul className="mt-3 space-y-2 text-sm text-[#475569] dark:text-[#94A3B8]">
                    <li>Display name</li>
                    <li>9-digit SafeChat number</li>
                    <li>Optional photo</li>
                  </ul>
                </div>

                <div className="border-t border-[#E2E6EC] pt-4 dark:border-[#1E2430]">
                  <h3 className="font-display text-sm font-semibold text-[#0F172A] dark:text-white">
                    Always hidden
                  </h3>
                  <ul className="mt-3 space-y-2 text-sm text-[#475569] dark:text-[#94A3B8]">
                    <li>Real phone number</li>
                    <li>Personal email</li>
                    <li>Full name &amp; birthday</li>
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Final CTA */}
        <section className="border-t border-[#E2E6EC] bg-[#F8FAFC] dark:border-[#1E2430] dark:bg-[#0E131B]">
          <div className="flex w-full flex-col items-start justify-between gap-6 px-5 py-14 sm:flex-row sm:items-center sm:px-8 lg:px-12 lg:py-16 xl:px-16">
            <div>
              <h2 className="text-balance font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl dark:text-white">
                Claim your free SafeChat number.
              </h2>
              <p className="mt-1.5 text-sm text-[#475569] dark:text-[#94A3B8]">
                Private chat in seconds. No downloads needed.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex min-h-[46px] items-center justify-center whitespace-nowrap shrink-0 rounded-xl border border-[#D8DEE8] px-5 text-sm font-semibold text-[#0F172A] transition-colors hover:bg-white dark:border-[#242C3A] dark:text-white dark:hover:bg-[#141A24]"
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={onCreateAccount}
                className="sc-accent-bg inline-flex min-h-[46px] items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-xl px-5 text-sm font-semibold transition-colors"
              >
                <span>Get free number</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-[#E2E6EC] bg-white dark:border-[#1E2430] dark:bg-[#0B0E14]">
        <div className="flex w-full flex-wrap items-center justify-between gap-4 px-5 py-7 text-sm text-[#64748B] sm:px-8 lg:px-12 xl:px-16 dark:text-[#94A3B8]">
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
          </div>

          <div className="flex items-center gap-5 text-xs">
            <a
              href="#features"
              className="whitespace-nowrap transition-colors hover:text-[#0F172A] dark:hover:text-white"
            >
              Moments
            </a>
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
