"use client";

/**
 * Applies the saved theme before the first paint (no light→dark flash).
 * Pattern from the Next.js "preventing flash before hydration" guide: the script runs while
 * the HTML is parsed; on the client the tag renders as inert text/plain.
 */
const script = `(function(){try{var t=localStorage.getItem('theme');var d=t==='dark'||((!t||t==='system')&&matchMedia('(prefers-color-scheme: dark)').matches);var r=document.documentElement;r.classList.toggle('dark',d);r.style.colorScheme=d?'dark':'light';}catch(e){}})();`;

export function ThemeScript() {
  return (
    <script
      type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: script }}
    />
  );
}
