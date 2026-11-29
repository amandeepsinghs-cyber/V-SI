import type { ComponentType } from 'react';
import type { FeatureId } from './ids';
import { HomeScreen } from './home/HomeScreen';
import { LensScreen } from './lens/LensScreen';
import { AskScreen } from './ask/AskScreen';
import { GuideScreen } from './guide/GuideScreen';
import { ReportsScreen } from './reports/ReportsScreen';
import { InboxScreen } from './inbox/InboxScreen';

export type { FeatureId };

export interface FeatureDef {
  id: FeatureId;
  label: string;
  icon: string;
  /** Which shells expose this feature in primary navigation. */
  shells: Array<'desktop' | 'mobile'>;
  Screen: ComponentType;
}

/** Single feature registry: features are written once and mounted by both shells. */
export const FEATURES: FeatureDef[] = [
  { id: 'home', label: 'Home', icon: '◉', shells: ['desktop', 'mobile'], Screen: HomeScreen },
  { id: 'lens', label: 'Lens', icon: '◎', shells: ['desktop', 'mobile'], Screen: LensScreen },
  { id: 'ask', label: 'Ask', icon: '✦', shells: ['desktop', 'mobile'], Screen: AskScreen },
  { id: 'guide', label: 'Guide', icon: '☰', shells: ['desktop', 'mobile'], Screen: GuideScreen },
  { id: 'reports', label: 'Reports', icon: '▤', shells: ['desktop', 'mobile'], Screen: ReportsScreen },
  { id: 'inbox', label: 'Approvals', icon: '✓', shells: ['desktop'], Screen: InboxScreen },
];

export const screenFor = (id: FeatureId) => (FEATURES.find((f) => f.id === id) ?? FEATURES[0]).Screen;
