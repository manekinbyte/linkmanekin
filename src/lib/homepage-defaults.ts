export type SwatchTone = 'noir' | 'white' | 'linen' | 'gold';

export const DEFAULT_HOMEPAGE_CONFIG = {
  version: 1 as const,
  updatedAt: "2026-12-07T00:00:00.000Z",
  seo: {
    title: "Jual Manekin Display untuk Butik & Toko Baju",
    description: "Jual manekin pria, wanita, sports dan jahit untuk butik dan toko baju, plus hanger, gawangan dan custom finishing. Studio di Kota Tangerang."
  },
  announcement: {
    enabled: false,
    text: "",
    linkLabel: "",
    linkHref: ""
  },
  sections: {
    hero: true,
    useCases: true,
    manifesto: true,
    catalog: true,
    finishing: true,
    lookbook: true,
    studio: true,
    journal: true,
    social: true
  },
  hero: {
    eyebrow: "LINK MANEKIN / PRODUCT COLLECTION",
    titleLine1: "Jual manekin",
    titleEmphasis: "untuk butik.",
    intro: "Pilih manekin berdasarkan kategori busana, proporsi, pose, material, dan finishing. Fokus kami: produk yang benar-benar bekerja di lantai retail.",
    primaryCta: {
      label: "Lihat katalog manekin",
      href: "/katalog/"
    },
    secondaryCta: {
      label: "Minta rekomendasi ↗",
      href: "/kontak/"
    },
    featuredCards: [
      {
        id: "CS-01",
        eyebrow: "CS-01 / WOMEN'S RETAIL",
        title: "The Muse",
        meta: "Matte White · Fiberglass Reinforced",
        href: "/manekin-wanita/",
        image: "/images/photos/mannequin-muse.webp",
        imageAlt: "CS-01 The Muse, manekin wanita untuk butik dan retail"
      },
      {
        id: "CS-02",
        eyebrow: "CS-02 / MEN'S RETAIL",
        title: "The Essential",
        meta: "Matte White · Fiberglass Reinforced",
        href: "/manekin-pria/",
        image: "/images/photos/mannequin-essential.webp",
        imageAlt: "CS-02 The Essential, manekin pria untuk menswear dan distro"
      }
    ],
    footerTags: [
      "MANEKIN WANITA",
      "MANEKIN PRIA",
      "SPORTS MANNEQUIN",
      "DRESSMAKER"
    ]
  },
  useCases: {
    eyebrow: "01 / SHOP BY USE CASE",
    titleLine1: "Produk yang berbeda.",
    titleEmphasis: "Fungsi yang jelas.",
    description: "Bukan moodboard generik. Setiap kategori di bawah langsung menunjukkan tipe manekin yang bisa dipilih untuk kebutuhan retail Anda.",
    leadStory: {
      index: "01",
      eyebrow: "SP-01 / SPORTS",
      title: "The Sprinter",
      description: "Pose lari untuk menampilkan gerak, siluet, dan potongan activewear.",
      spec: "Fiberglass Reinforced · Matte White",
      linkLabel: "Lihat sports mannequin",
      href: "/sports-mannequin/",
      image: "/images/photos/mannequin-sprinter.webp",
      imageAlt: "SP-01 The Sprinter, manekin sports pose lari untuk activewear"
    },
    pairStories: [
      {
        index: "02",
        eyebrow: "DR-01 / DRESSMAKER",
        title: "The Atelier",
        description: "Torso untuk membaca jatuh kain, proporsi, draping, dan presentasi busana.",
        spec: "Pinstickable Foam · Raw Linen",
        linkLabel: "Lihat manekin jahit",
        href: "/manekin-jahit/",
        image: "/images/photos/dressmaker-couture.webp",
        imageAlt: "DR-01 The Atelier, dressmaker mannequin untuk draping dan fitting"
      },
      {
        index: "03",
        eyebrow: "CS-01 / WOMEN'S RETAIL",
        title: "The Muse",
        description: "Postur tenang untuk butik, womenswear, layering, dan window display.",
        spec: "Fiberglass Reinforced · Matte White",
        linkLabel: "Lihat manekin wanita",
        href: "/manekin-wanita/",
        image: "/images/photos/mannequin-muse.webp",
        imageAlt: "CS-01 The Muse, manekin wanita untuk butik dan display retail"
      }
    ]
  },
  manifesto: {
    eyebrow: "02 / FORM · FIT · FINISH",
    quote: "Display yang baik bukan dekorasi. Ia mengarahkan cara produk dilihat, tanpa meminta perhatian lebih besar daripada produknya sendiri.",
    links: [
      {
        label: "Wanita ↗",
        href: "/manekin-wanita/"
      },
      {
        label: "Pria ↗",
        href: "/manekin-pria/"
      },
      {
        label: "Atelier ↗",
        href: "/manekin-jahit/"
      },
      {
        label: "Display system ↗",
        href: "/perlengkapan-display-toko-baju/"
      }
    ]
  },
  catalog: {
    eyebrow: "03 / SELECTED FORMS",
    titleLine1: "Pilih dengan data.",
    titleEmphasis: "Bukan tebakan.",
    ctaLabel: "Lihat seluruh koleksi",
    ctaHref: "/katalog/",
    featuredProductIds: [
      "SP-01",
      "SP-02",
      "CS-01",
      "CS-02"
    ],
    showToolbar: true,
    note: "Foto produk asli koleksi Link Manekin. Dimensi referensi; konfirmasi ukuran, finishing, dan stok dengan studio saat pemesanan."
  },
  finishing: {
    annotation: "SURFACE STUDIES / 01—03",
    eyebrow: "04 / MATERIAL & FINISH",
    titleLine1: "Satu bentuk.",
    titleEmphasis: "Banyak karakter.",
    description: "Finishing bukan kosmetik terakhir. Permukaan, base, dan detail menentukan bagaimana bentuk berinteraksi dengan cahaya, busana, dan ruang.",
    swatches: [
      {
        label: "Matte Noir",
        tone: "noir" as SwatchTone
      },
      {
        label: "Gloss White",
        tone: "white" as SwatchTone
      },
      {
        label: "Raw Linen",
        tone: "linen" as SwatchTone
      },
      {
        label: "Brushed Gold",
        tone: "gold" as SwatchTone
      }
    ],
    ctaLabel: "Eksplorasi finishing",
    ctaHref: "/kustom-finishing/"
  },
  lookbook: {
    eyebrow: "RETAIL LOOKBOOK & INSPIRASI DISPLAY",
    titleLine1: "Visual merchandising",
    titleEmphasis: "di ruang nyata.",
    description: "8 referensi penataan display butik, distro, dan atelier. Lihat bagaimana bentuk, pencahayaan, dan material gawangan bekerja menyatu mengangkat nilai busana Anda.",
    ctaLinkLabel: "Lihat paket perlengkapan toko ↗",
    ctaLinkHref: "/perlengkapan-display-toko-baju/",
    items: [
      {
        image: "/images/lookbook/urban-techwear-mannequin-display.png",
        title: "Urban Techwear & Streetwear Display",
        concept: "DISTRO & ACTIVEWEAR",
        description: "Pose modern dan finishing matte noir untuk mempertegas siluet jacket, hoodie, dan tactical cargo.",
        orientation: "portrait" as "portrait" | "landscape"
      },
      {
        image: "/images/lookbook/modern-boutique-mannequin-display-4.png",
        title: "Modern Boutique Minimalist",
        concept: "CLEAN RETAIL FLOW",
        description: "Form headless dengan pencahayaan warm spot yang membiarkan busana tetap menjadi fokus utama visual customer.",
        orientation: "portrait" as "portrait" | "landscape"
      },
      {
        image: "/images/lookbook/modern-boutique-mannequin-display-3.png",
        title: "Boutique Tailoring & Dress Display",
        concept: "TAILORING & DRESS",
        description: "Proporsi tubuh yang proporsional untuk kebaya, dress semi-formal, dan setelan blazer tanpa kerutan bahan.",
        orientation: "portrait" as "portrait" | "landscape"
      },
      {
        image: "/images/lookbook/streetwear-mannequin-modern-boutique.png",
        title: "Streetwear Stance & Menswear",
        concept: "MENSWEAR & DENIM",
        description: "Postur pria yang kokoh dan dinamis untuk layered styling, kemeja flannel, denim, dan outerwear.",
        orientation: "portrait" as "portrait" | "landscape"
      },
      {
        image: "/images/lookbook/mannequin-showroom-lookbook-collage.png",
        title: "Complete Showroom & Store Display",
        concept: "MULTI-ANGLE SHOWCASE",
        description: "Kombinasi harmonis antara manekin pose utama, gawangan industrial pipa hitam, dan hanger kayu solid.",
        orientation: "landscape" as "portrait" | "landscape"
      },
      {
        image: "/images/lookbook/premium-mannequin-showroom-moodboard.png",
        title: "Luxury Retail Moodboard",
        concept: "WARM LUXURY ATELIER",
        description: "Eksplorasi material linen, brass accents, dan pencahayaan studio untuk butik desainer dan bridal boutique.",
        orientation: "landscape" as "portrait" | "landscape"
      },
      {
        image: "/images/lookbook/modern-mannequin-retail-moodboard.png",
        title: "Retail Fixtures Pairing",
        concept: "FIXTURES & DISPLAY SYSTEM",
        description: "Penyelarasan antara stand gantry linen, display kepala cermin, dan dudukan display kayu dalam satu ekosistem toko.",
        orientation: "landscape" as "portrait" | "landscape"
      },
      {
        image: "/images/lookbook/mannequin-lookbook-warm-retail-collage.png",
        title: "Warm Atelier & Dressmaker Forms",
        concept: "COUTURE & FITTING",
        description: "Dressmaker form berbalut linen dengan base kayu dan tripod stand untuk studio jahit dan galeri gaun.",
        orientation: "landscape" as "portrait" | "landscape"
      }
    ],
    banner: {
      eyebrow: "KONSULTASI DISPLAY TOKO",
      title: "Punya konsep toko atau foto ruangan?",
      description: "Kirimkan ukuran ruang dan konsep visual toko Anda via WhatsApp. Studio kami bantu seleksi manekin dan gawangan yang proporsional.",
      buttonLabel: "Konsultasi via WhatsApp ↗",
      buttonHref: "https://wa.me/6285139148009?text=Halo%20Link%20Manekin%2C%20saya%20tertarik%20dengan%20referensi%20lookbook%20display%20toko%20dan%20ingin%20konsultasi%20penataan."
    }
  },
  studio: {
    eyebrow: "05 / FROM OUR STUDIO TO YOUR SPACE",
    titleLine1: "Pilih lebih tepat.",
    titleEmphasis: "Pesan lebih jelas.",
    intro: "Ceritakan jenis busana, kebutuhan ruang, jumlah unit, dan kota pengiriman. Kami bantu mempersempit pilihan bentuk sampai finishing sebelum penawaran disusun.",
    steps: [
      {
        number: "01",
        title: "Pilih bentuk",
        description: "Bandingkan pose, kategori, dan proporsi yang relevan."
      },
      {
        number: "02",
        title: "Selaraskan finish",
        description: "Tentukan material, warna, tekstur, dan karakter base."
      },
      {
        number: "03",
        title: "Susun RFQ",
        description: "Kirim kebutuhan multi-item dalam format WhatsApp yang rapi."
      }
    ]
  },
  journal: {
    eyebrow: "06 / THE DISPLAY JOURNAL",
    titleLine1: "Beli lebih paham.",
    titleEmphasis: "Display lebih matang.",
    ctaLabel: "Lihat semua artikel ↗",
    ctaHref: "/artikel/",
    articleCount: 3
  },
  social: {
    eyebrow: "FROM THE SOCIAL STUDIO",
    titleLine1: "Bentuk yang hidup",
    titleEmphasis: "di luar katalog.",
    description: "Lihat update terbaru, detail produk, dan video display langsung dari kanal resmi Link Manekin.",
    instagram: {
      label: "INSTAGRAM",
      handle: "@linkmanekin",
      url: "https://www.instagram.com/linkmanekin/",
      linkLabel: "Buka Instagram ↗",
      embedUrl: "https://www.instagram.com/linkmanekin/embed/"
    },
    tiktok: {
      label: "TIKTOK",
      handle: "@linkmanekinindonesia",
      url: "https://www.tiktok.com/@linkmanekinindonesia",
      uniqueId: "linkmanekinindonesia",
      linkLabel: "Buka TikTok ↗"
    }
  }
};

export type HomepageConfig = typeof DEFAULT_HOMEPAGE_CONFIG;
