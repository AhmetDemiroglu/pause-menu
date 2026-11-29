import { createContext, useContext } from 'react';

/**
 * Ust cubugun ALTINDA, icerigin ustunde duran yapiskan serit yuksekligi (sekme bar'i). Altinda kalan
 * video "ekrana tam girmis" sayilmaz. Varsayilan: serit yok.
 */
const VideoInsetContext = createContext(0);

export const VideoInsetProvider = VideoInsetContext.Provider;

export const useVideoTopInset = (): number => useContext(VideoInsetContext);

/** Yapiskan sekme bar'i: SegmentedTabs (44) + ust ve alt bosluk (8 + 8). */
export const PINNED_TABS_HEIGHT = 60;
