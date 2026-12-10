import editorialFashionBannerImg from '../assets/images/editorial_fashion_banner_1796192289014.jpg';
import editorialLifestyleBannerImg from '../assets/images/editorial_lifestyle_collection_1796192287692.jpg';
import heroCuratedFindsImg from '../assets/images/hero_curated_finds_1796189177221.jpg';
import heroFashionLifestyleImg from '../assets/images/hero_fashion_lifestyle_1796193050626.jpg';
import promoAccessoriesBeautyImg from '../assets/images/promo_accessories_beauty_1796193050079.jpg';
import sampleBeautySkincareImg from '../assets/images/sample_beauty_skincare_1796193049377.jpg';
import sampleBrassLampImg from '../assets/images/sample_brass_lamp_1796189178447.jpg';
import sampleCottonKurtiImg from '../assets/images/sample_cotton_kurti_1796189177190.jpg';
import sampleCrossbodyBagImg from '../assets/images/sample_crossbody_bag_1796189178431.jpg';
import sampleFootwearLoafersImg from '../assets/images/sample_footwear_loafers_1796193048096.jpg';
import sampleKidsOutfitImg from '../assets/images/sample_kids_outfit_1796193047959.jpg';
import sampleMensShirtImg from '../assets/images/sample_mens_shirt_1796193047549.jpg';
import sampleNavyEarbudsImg from '../assets/images/sample_navy_earbuds_1796189179882.jpg';
import sampleSpiceRackImg from '../assets/images/sample_spice_rack_1796189179017.jpg';
import type { Category, Product } from '../types/catalog';

export const BUNDLED_HERO_SHOWCASE_IMAGE = heroCuratedFindsImg;
export const BUNDLED_HERO_LIFESTYLE_BANNER = heroFashionLifestyleImg;
export const BUNDLED_EDITORIAL_FASHION_BANNER = editorialFashionBannerImg;
export const BUNDLED_EDITORIAL_LIFESTYLE_BANNER = editorialLifestyleBannerImg;
export const BUNDLED_PROMO_ACCESSORIES_BANNER = promoAccessoriesBeautyImg;

const BUNDLED_ASSETS_BY_FILENAME: Record<string, string> = {
  'hero_curated_finds_1796189177221.jpg': heroCuratedFindsImg,
  'hero_fashion_lifestyle_1796193050626.jpg': heroFashionLifestyleImg,
  'editorial_fashion_banner_1796192289014.jpg': editorialFashionBannerImg,
  'editorial_lifestyle_collection_1796192287692.jpg': editorialLifestyleBannerImg,
  'promo_accessories_beauty_1796193050079.jpg': promoAccessoriesBeautyImg,
  'sample_beauty_skincare_1796193049377.jpg': sampleBeautySkincareImg,
  'sample_brass_lamp_1796189178447.jpg': sampleBrassLampImg,
  'sample_cotton_kurti_1796189177190.jpg': sampleCottonKurtiImg,
  'sample_crossbody_bag_1796189178431.jpg': sampleCrossbodyBagImg,
  'sample_footwear_loafers_1796193048096.jpg': sampleFootwearLoafersImg,
  'sample_kids_outfit_1796193047959.jpg': sampleKidsOutfitImg,
  'sample_mens_shirt_1796193047549.jpg': sampleMensShirtImg,
  'sample_navy_earbuds_1796189179882.jpg': sampleNavyEarbudsImg,
  'sample_spice_rack_1796189179017.jpg': sampleSpiceRackImg,
};

export const BUNDLED_CATEGORY_COVER_IMAGES: Record<string, string> = {
  'cat-women': sampleCottonKurtiImg,
  'cat-men': sampleMensShirtImg,
  'cat-kids': sampleKidsOutfitImg,
  'cat-beauty': sampleBeautySkincareImg,
  'cat-electronics': sampleNavyEarbudsImg,
  'cat-home-living': sampleBrassLampImg,
  'cat-footwear': sampleFootwearLoafersImg,
  'cat-accessories': sampleCrossbodyBagImg,
};

export const BUNDLED_CATEGORY_COVER_IMAGES_BY_SLUG: Record<string, string> = {
  women: sampleCottonKurtiImg,
  men: sampleMensShirtImg,
  kids: sampleKidsOutfitImg,
  beauty: sampleBeautySkincareImg,
  electronics: sampleNavyEarbudsImg,
  'home-living': sampleBrassLampImg,
  footwear: sampleFootwearLoafersImg,
  accessories: sampleCrossbodyBagImg,
};

/**
 * Resolves any static `/src/assets/images/<filename>` reference from sample catalog data
 * to its Vite-bundled production asset URL so images resolve reliably on Netlify and local builds.
 */
export function resolveBundledSampleImageUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  const match = trimmed.match(/(?:^|\/)src\/assets\/images\/([^/?#]+)$/i);
  if (match?.[1]) {
    const filename = match[1].toLowerCase();
    return BUNDLED_ASSETS_BY_FILENAME[filename] ?? trimmed;
  }
  return trimmed;
}

export function resolveBundledProductAssets(product: Product): Product {
  const resolvedImages = product.images
    .map((img) => resolveBundledSampleImageUrl(img))
    .filter(Boolean);
  const resolvedPrimary =
    resolveBundledSampleImageUrl(product.image) || resolvedImages[0] || '';
  return {
    ...product,
    image: resolvedPrimary,
    images:
      resolvedImages.length > 0
        ? resolvedImages
        : resolvedPrimary
          ? [resolvedPrimary]
          : [],
  };
}

export function resolveBundledCategoryAssets(category: Category): Category {
  const resolvedExisting = category.imageUrl
    ? resolveBundledSampleImageUrl(category.imageUrl)
    : '';
  const slugKey = (category.slug ?? '').trim().toLowerCase();
  const fallbackCover =
    BUNDLED_CATEGORY_COVER_IMAGES[category.id] ??
    BUNDLED_CATEGORY_COVER_IMAGES_BY_SLUG[slugKey] ??
    '';
  return {
    ...category,
    imageUrl: resolvedExisting || fallbackCover,
    active: category.active !== false,
  };
}
