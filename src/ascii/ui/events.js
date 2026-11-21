export class UIEvent {
  constructor(type, props = {}) {
    this.type = type;
    this.target = null;     // element the event was aimed at
    this.element = null;    // element currently handling it (changes while bubbling)
    this.x = 0; this.y = 0; // cell coordinates on screen
    this.fx = 0; this.fy = 0; // fractional cell coordinates
    this.localX = 0; this.localY = 0; // relative to `element`
    this.button = 0; this.deltaY = 0;
    this.detail = 1;        // click count for mousedown/mouseup/click (2 = double-click, 3 = triple)
    this.key = ''; this.code = ''; this.text = '';
    this.shift = false; this.ctrl = false; this.alt = false; this.meta = false;
    this.defaultPrevented = false;
    this.propagationStopped = false;
    Object.assign(this, props);
  }
  preventDefault() { this.defaultPrevented = true; }
  stopPropagation() { this.propagationStopped = true; }
}

export const ownerMethodName = (type) => 'on' + type[0].toUpperCase() + type.slice(1);
