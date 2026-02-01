import '@neuralfeed/ui/dashboard.css';
import { mount } from '../mount';
import { tauriSource } from '../source';
import { MacWindow } from './MacWindow';

mount(<MacWindow source={tauriSource()} />);
