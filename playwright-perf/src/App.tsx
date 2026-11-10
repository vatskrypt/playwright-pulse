/**
 * @file src/App.tsx
 * VestMind Performance & Monitoring Dashboard Root Component.
 */

import React from 'react';
import { DiscoveryViewer } from './components/DiscoveryViewer.tsx';

export default function App() {
  return (
    <main>
      <DiscoveryViewer />
    </main>
  );
}
