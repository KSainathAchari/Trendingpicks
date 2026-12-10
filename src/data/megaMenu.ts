export interface MegaMenuColumn {
  heading: string;
  links: { label: string; to: string }[];
}

export interface CategoryMegaMenu {
  slug: string;
  tagline: string;
  columns: MegaMenuColumn[];
  spotlightProductSlug: string;
}

export const MEGA_MENU_BY_SLUG: Record<string, CategoryMegaMenu> = {
  women: {
    slug: 'women',
    tagline: 'Handloom kurtis, festive sets, and effortless daily ethnic staples.',
    spotlightProductSlug: 'ochre-handloom-cotton-kurti',
    columns: [
      {
        heading: 'Ethnic & Fusion',
        links: [
          { label: 'Handloom Kurtis', to: '/categories/women?q=kurti' },
          { label: 'Cotton Daily Wear', to: '/categories/women?q=cotton' },
          { label: 'Festive Silhouettes', to: '/categories/women' },
        ],
      },
      {
        heading: 'Curated Edits',
        links: [
          { label: 'New Arrivals in Women', to: '/categories/women' },
          { label: 'Everyday Neutrals & Ochre', to: '/categories/women?q=ochre' },
          { label: 'Explore All Women Picks', to: '/categories/women' },
        ],
      },
    ],
  },
  men: {
    slug: 'men',
    tagline: 'Tailored cotton-linen shirts and relaxed smart-casual essentials.',
    spotlightProductSlug: 'mens-tailored-cotton-linen-shirt',
    columns: [
      {
        heading: 'Topwear & Smart Casual',
        links: [
          { label: 'Cotton-Linen Shirts', to: '/categories/men?q=linen' },
          { label: 'Button-Down Staples', to: '/categories/men?q=shirt' },
          { label: 'Work-to-Weekend Layers', to: '/categories/men' },
        ],
      },
      {
        heading: 'Curated Edits',
        links: [
          { label: 'Navy & Earthy Tones', to: '/categories/men?q=navy' },
          { label: 'New Arrivals in Men', to: '/categories/men' },
          { label: 'Explore All Men Picks', to: '/categories/men' },
        ],
      },
    ],
  },
  kids: {
    slug: 'kids',
    tagline: 'Play-ready organic cotton co-ords and soft everyday apparel.',
    spotlightProductSlug: 'kids-ochre-striped-organic-coord',
    columns: [
      {
        heading: 'Everyday Comfort',
        links: [
          { label: 'Two-Piece Co-ord Sets', to: '/categories/kids?q=striped' },
          { label: 'Organic Cotton Knits', to: '/categories/kids?q=cotton' },
          { label: 'Playtime Essentials', to: '/categories/kids' },
        ],
      },
      {
        heading: 'Curated Edits',
        links: [
          { label: 'New Arrivals for Kids', to: '/categories/kids' },
          { label: 'Pastel & Ochre Picks', to: '/categories/kids?q=ochre' },
          { label: 'Explore All Kids Picks', to: '/categories/kids' },
        ],
      },
    ],
  },
  beauty: {
    slug: 'beauty',
    tagline: 'Botanical serums, daily hydration jars, and clean skincare steps.',
    spotlightProductSlug: 'botanical-vitamin-c-hydration-duo',
    columns: [
      {
        heading: 'Skincare Rituals',
        links: [
          { label: 'Brightening Serums', to: '/categories/beauty?q=serum' },
          { label: 'Daily Moisturizers', to: '/categories/beauty?q=hydration' },
          { label: 'Botanical Self-Care', to: '/categories/beauty' },
        ],
      },
      {
        heading: 'Curated Edits',
        links: [
          { label: 'Minimalist Routine Kits', to: '/categories/beauty' },
          { label: 'New in Beauty', to: '/categories/beauty' },
          { label: 'Explore All Beauty Picks', to: '/categories/beauty' },
        ],
      },
    ],
  },
  electronics: {
    slug: 'electronics',
    tagline: 'Compact wireless audio, desk gear, and portable daily tech.',
    spotlightProductSlug: 'matte-navy-wireless-earbuds',
    columns: [
      {
        heading: 'Audio & Commute',
        links: [
          { label: 'True Wireless Earbuds', to: '/categories/electronics?q=earbuds' },
          { label: 'Pocket Charging Cases', to: '/categories/electronics?q=wireless' },
          { label: 'Everyday Tech Gear', to: '/categories/electronics' },
        ],
      },
      {
        heading: 'Curated Edits',
        links: [
          { label: 'Matte Navy Essentials', to: '/categories/electronics?q=navy' },
          { label: 'Top Rated Electronics', to: '/categories/electronics' },
          { label: 'Explore All Electronics', to: '/categories/electronics' },
        ],
      },
    ],
  },
  'home-living': {
    slug: 'home-living',
    tagline: 'Ambient ceramic lighting, stoneware vases, and kitchen organizers.',
    spotlightProductSlug: 'ribbed-ceramic-brass-table-lamp',
    columns: [
      {
        heading: 'Decor & Lighting',
        links: [
          { label: 'Ceramic & Brass Lamps', to: '/categories/home-living?q=lamp' },
          { label: 'Stoneware Vases', to: '/categories/home-living?q=vase' },
          { label: 'Living Room Accents', to: '/categories/home-living' },
        ],
      },
      {
        heading: 'Kitchen & Countertop',
        links: [
          { label: 'Bamboo Spice Organizers', to: '/categories/home-living?q=spice' },
          { label: 'Space-Saving Racks', to: '/categories/home-living?q=bamboo' },
          { label: 'Explore All Home & Living', to: '/categories/home-living' },
        ],
      },
    ],
  },
  footwear: {
    slug: 'footwear',
    tagline: 'Versatile suede loafers and comfortable everyday silhouettes.',
    spotlightProductSlug: 'cognac-suede-everyday-loafers',
    columns: [
      {
        heading: 'Casual & Smart',
        links: [
          { label: 'Minimalist Suede Loafers', to: '/categories/footwear?q=loafers' },
          { label: 'Work-to-Weekend Slip-Ons', to: '/categories/footwear?q=suede' },
          { label: 'All Everyday Footwear', to: '/categories/footwear' },
        ],
      },
      {
        heading: 'Curated Edits',
        links: [
          { label: 'Cognac & Neutral Pairs', to: '/categories/footwear?q=cognac' },
          { label: 'New Arrivals in Footwear', to: '/categories/footwear' },
          { label: 'Explore All Footwear', to: '/categories/footwear' },
        ],
      },
    ],
  },
  accessories: {
    slug: 'accessories',
    tagline: 'Structured crossbody slings, daily carry bags, and finishing touches.',
    spotlightProductSlug: 'cognac-structured-crossbody-sling',
    columns: [
      {
        heading: 'Bags & Carry',
        links: [
          { label: 'Structured Crossbody Bags', to: '/categories/accessories?q=crossbody' },
          { label: 'Everyday Slings', to: '/categories/accessories?q=sling' },
          { label: 'Brass-Clasp Handbags', to: '/categories/accessories' },
        ],
      },
      {
        heading: 'Curated Edits',
        links: [
          { label: 'Cognac Carry Edit', to: '/categories/accessories?q=cognac' },
          { label: 'New in Accessories', to: '/categories/accessories' },
          { label: 'Explore All Accessories', to: '/categories/accessories' },
        ],
      },
    ],
  },
};
