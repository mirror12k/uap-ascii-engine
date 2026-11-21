// UAP ASCII Engine – public API
export { AsciiScreen, createAsciiGame } from './ascii/AsciiScreen.js';
export { AsciiRenderer } from './ascii/render/AsciiRenderer.js';
export { registerEffect, unregisterEffect, effectId, effectName, allEffects, POST_PRESETS } from './ascii/render/effects.js';

export { Surface, Style, FLAG } from './ascii/core/Surface.js';
export { Theme, DEFAULT_THEME } from './ascii/core/theme.js';
export { parseColor, rgba, blend, scale as scaleColor, lerp as lerpColor, NAMED as NAMED_COLORS } from './ascii/core/color.js';

export { CELL_W, CELL_H, FONT, FONT_NAMES, buildAtlas } from './ascii/font/atlas.js';
export { glyphIndex, charForIndex, LINE, maskFromArms, armsFromMask, LINE_BASE } from './ascii/font/cp437.js';

export { parseBlocks, parseInline, parseAttrs, splitChunks } from './ascii/markdown/parse.js';
export { layoutMarkdown, measureMarkdown, chunkCache } from './ascii/markdown/layout.js';

export { Rect } from './ascii/ui/Rect.js';
export { UIEvent } from './ascii/ui/events.js';
export { makeStyle } from './ascii/ui/style.js';
export { Element } from './ascii/ui/Element.js';
export { Box, BORDER_STYLES } from './ascii/ui/Box.js';
export { Group } from './ascii/ui/Group.js';
export { Canvas } from './ascii/ui/Canvas.js';
export { Button } from './ascii/ui/Button.js';
export { TextEditBox } from './ascii/ui/TextEditBox.js';
export { TextModel } from './ascii/ui/TextModel.js';
export { clipboard } from './ascii/ui/clipboard.js';
export { State, createState, useState, computed } from './ascii/ui/state.js';
export { overlayStyle } from './ascii/ui/style.js';
export { TextInput } from './ascii/ui/TextInput.js';
export { TextArea } from './ascii/ui/TextArea.js';
export { MarkdownBox, MarkdownText } from './ascii/ui/MarkdownBox.js';

// the underlying engine, for convenience
export { Game, Entity, Shader, Input } from './uap.js';
