// ============================================================================
// no rooms: a build without a room server (ROOM_SERVER unset) uses this instead of net.js, and leaves out the
// rooms parts of template.html (between the rooms markers), so it doesn't carry them
// ============================================================================
function mkNet() { return { tick() {}, tags() {}, chat() {}, name: () => '', key: () => false, pad: () => false, boot() {} }; }
