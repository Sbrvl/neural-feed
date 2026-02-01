import { DataSourceProvider } from '@neuralfeed/ui';
import { mount } from '../mount';
import { tauriSource } from '../source';
import { Panel } from './Panel';

mount(
  <DataSourceProvider source={tauriSource()}>
    <Panel />
  </DataSourceProvider>,
);
