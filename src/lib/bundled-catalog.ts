import { products } from '../data/products';
import cms from '../data/products-cms.json';
import { emptyProductsCms, mergeProductsCatalog, validateAndNormalizeProductsCms } from './products-schema';

const parsed = validateAndNormalizeProductsCms(cms);

/** Katalog saat build: dipakai halaman statis dan script browser. */
export const bundledProducts = mergeProductsCatalog(products, parsed.ok ? parsed.data : emptyProductsCms());
