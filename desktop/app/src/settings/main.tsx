import { mount } from '../mount';
import { paneOf, Settings } from './Settings';

mount(<Settings initial={paneOf(window.location.hash)} />);
