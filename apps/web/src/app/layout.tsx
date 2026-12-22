import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'PitchOps — Sports Tournament Scheduler & Realtime Match Center',
  description:
    'Berger Round-Robin + Constraint Pitch Scheduler + FIFA Head-to-Head Standings + Live Socket.IO Bracket & Shareable Matchday Posters.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
