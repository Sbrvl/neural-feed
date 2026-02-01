import { mount } from '../../ui/mount';
import { browserActions } from './actions';
import { Blocked } from './Blocked';
import './blocked.css';

mount(<Blocked search={location.search} actions={browserActions} />);
