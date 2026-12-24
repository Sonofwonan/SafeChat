import type { GiftCardBrand } from '../../shared/types';
import appleFront from '../assets/images/apple_card_front_1797759596259.jpg';
import appleBack from '../assets/images/apple_card_back_1797759597406.jpg';
import razerFront from '../assets/images/razer_card_front_1797759596276.jpg';
import razerBack from '../assets/images/razer_card_back_en_1797759620346.jpg';
import steamFront from '../assets/images/steam_card_front_clean_1798096975828.jpg';
import steamBack from '../assets/images/steam_card_back_1797759598177.jpg';

export const GIFT_CARD_SAMPLE_IMAGES: Record<GiftCardBrand, { front: string; back: string }> = {
  apple: {
    front: appleFront,
    back: appleBack,
  },
  razer_gold: {
    front: razerFront,
    back: razerBack,
  },
  steam: {
    front: steamFront,
    back: steamBack,
  },
};
