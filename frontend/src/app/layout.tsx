import type { Metadata } from 'next';
import type { ReactNode } from 'react';
// Carbon's precompiled stylesheet: the Turbopack Sass importer cannot resolve Carbon's relative @forward chain.
import '@carbon/styles/css/styles.min.css';
import '../styles/index.scss';
import { Providers } from './providers';

export const metadata: Metadata = {
  title: 'Clearview Complaints Workbench',
  description: 'Monitoring workbench for the Clearview complaints swarm (synthetic data only)',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
