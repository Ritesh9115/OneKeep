// Computers and tablets get the 3D animation. Phones get a street map and never download the 3D code.
import './journey/list.js';

if (document.documentElement.classList.contains('phone')) import('./map/index.js');
else {
  import('./journey/index.js');
  import('./story/index.js');
}
