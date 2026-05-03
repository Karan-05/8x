import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: '8x · Creator Communication Platform',
  description: 'Transactional outbox → durable events → creator-scoped inbox',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full">
      <body className="h-full bg-[#0D1117] text-slate-200 antialiased">{children}</body>
    </html>
  );
}
