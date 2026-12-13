import ThemeToggle from "./theme-toggle";

// Only show this after session checks. A route loading.tsx would send a
// 200 response before the server could redirect a signed-in or blocked user.
export default function Loading() {
  return <main className="status-page">
    <ThemeToggle />
    <p className="typing" role="status"><span aria-hidden="true" />Wczytuję stronę…</p>
  </main>;
}
