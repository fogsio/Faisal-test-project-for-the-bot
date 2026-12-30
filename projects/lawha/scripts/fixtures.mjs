// Generates the stub images used by the Playwright tests (drawn from code).
import { testImage } from './png.mjs';

export const STUB_IMAGE = testImage(768, 1024, 1);
export const STUB_IMAGE_SMALL = testImage(512, 512, 2);
