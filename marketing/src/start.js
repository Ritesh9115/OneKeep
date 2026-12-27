// Everyone gets the globe. On phones it ends on a street map, so they never download the 3D market.
import './journey/list.js';

import('./journey/index.js');
if (!document.documentElement.classList.contains('phone')) import('./story/index.js');
