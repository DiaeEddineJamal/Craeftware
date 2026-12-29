// beui.dev/components/agents/image-generation (MIT, © 2026 Saurabh Chauhan; registry
// https://beui.dev/r/image-generation.json, checked 2026-12-21, no Pro key). The registry's agent Image
// Generation (the one Chat App ships) is, line for line, the component already copied for D114 into
// motion/image-generation.tsx (Phosphor icons, logical sides, on the start side under its reply, the status
// shimmering while the image is made). One copy only: this path re-exports it, so Chat App's parts import it
// where beUI puts it (D131).
export {
  ImageGeneration,
  type ImageGenerationMessages,
  type ImageGenerationProps,
  type ImageGenerationStatus,
  imageGenerationMessages,
} from '@craeftware/ui/motion/image-generation';
