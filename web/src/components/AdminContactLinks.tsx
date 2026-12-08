export const ADMIN_CONTACT = {
  facebookUrl: 'https://www.facebook.com/NE.voanhkhoa/',
  gmail: 'anhkhoa250725@gmail.com',
} as const;

interface AdminContactLinksProps {
  compact?: boolean;
}

export function AdminContactLinks({ compact = false }: AdminContactLinksProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <a
        href={ADMIN_CONTACT.facebookUrl}
        target="_blank"
        rel="noopener noreferrer"
        className={`inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 font-medium text-blue-700 transition hover:bg-blue-100 ${
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-xs'
        }`}
      >
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          className="h-4 w-4 shrink-0"
          aria-hidden="true"
        >
          <path d="M22 12c0-5.523-4.477-10-10-10S2 6.477 2 12c0 4.991 3.657 9.128 8.438 9.878v-6.987h-2.54V12h2.54V9.797c0-2.506 1.492-3.89 3.777-3.89 1.094 0 2.238.195 2.238.195v2.46h-1.26c-1.243 0-1.63.771-1.63 1.562V12h2.773l-.443 2.89h-2.33v6.988C18.343 21.128 22 16.991 22 12z" />
        </svg>
        <span>Facebook</span>
      </a>

      <a
        href={`mailto:${ADMIN_CONTACT.gmail}?subject=${encodeURIComponent(
          "[SolBia's Maps] Liên hệ duyệt địa điểm / phân quyền",
        )}`}
        className={`inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 font-medium text-red-700 transition hover:bg-red-100 ${
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-xs'
        }`}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-4 w-4 shrink-0"
          aria-hidden="true"
        >
          <rect width="20" height="16" x="2" y="4" rx="2" />
          <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
        </svg>
        <span>Gmail ({ADMIN_CONTACT.gmail})</span>
      </a>
    </div>
  );
}
