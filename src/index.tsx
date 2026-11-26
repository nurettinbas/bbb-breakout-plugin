import * as React from 'react';
import * as ReactDOM from 'react-dom/client';
import BreakoutPlanner from './components/breakout-planner/component';

const uuid = document.currentScript?.getAttribute('uuid') || 'root';
const pluginName = document.currentScript?.getAttribute('pluginName') || 'BbbBreakoutPlugin';

const root = ReactDOM.createRoot(document.getElementById(uuid) as HTMLElement);
root.render(
  <BreakoutPlanner {...{ pluginUuid: uuid, pluginName }} />,
);
