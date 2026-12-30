"use client";

import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { Window } from "@/components/Common/Window";
import ui from "@/components/Common/Window.module.css";
import { generateAiImage, getAiCapabilities, type AiAvailability, type AiCapabilities, type GenerateAiImageResult } from "@/lib/api";
import styles from "./AiImageModal.module.css";

type Props = {
  onClose: () => void;
  initialPrompt?: string;
  sketchBase64?: string;
  /** The drawing was not selected, but is what was drawn last. */
  isClusterUsed?: boolean;
  onGenerate: (imageUrl: string, width: number, height: number) => void;
};

const AI_IMAGE_STYLES = [
  ["digital", "Digital art"], ["photo", "Photo"], ["3d", "3D render"],
  ["anime", "Anime"], ["cyberpunk", "Cyberpunk"], ["watercolor", "Watercolor"], ["vector", "Vector"]
] as const;

const availabilityMessage: Record<NonNullable<AiAvailability>, string> = {
  not_configured: "Image generation needs a provider key on this server.",
  credit: "The configured image providers are out of generation credit. Contact the site owner.",
  key: "The image provider rejected this server’s key. Contact the site owner.",
  permission: "This server’s key needs permission to generate images.",
  unreachable: "Could not reach the image service. Close this window and open it again to retry."
};

/** One stage for the whole story: your drawing, then the image that is being made from it, then the result. */
export function AiImageModal({ onClose, initialPrompt = "", sketchBase64, isClusterUsed = false, onGenerate }: Props) {
  const [prompt, setPrompt] = useState(initialPrompt);
  const [styleId, setStyleId] = useState<string>(AI_IMAGE_STYLES[0][0]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [activeSketch, setActiveSketch] = useState(sketchBase64);
  const [capabilities, setCapabilities] = useState<AiCapabilities | null>(null);
  const [generatedResult, setGeneratedResult] = useState<GenerateAiImageResult | null>(null);
  const [naturalDimensions, setNaturalDimensions] = useState<{ width: number; height: number } | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let isOpen = true;
    void getAiCapabilities().then((found) => { if (isOpen) setCapabilities(found); });
    if (window.matchMedia("(pointer: fine)").matches) inputRef.current?.focus({ preventScroll: true });
    return () => { isOpen = false; };
  }, []);

  const hasSketch = Boolean(activeSketch);
  const useSketch = hasSketch && Boolean(capabilities?.sketch);
  const canGenerate = useSketch || Boolean(capabilities?.text);
  const canSubmit = canGenerate && !isGenerating && Boolean(prompt.trim());
  const buttonLabel = useSketch ? "Generate from sketch" : "Generate from text";

  const handleGenerate = async (event: FormEvent) => {
    event.preventDefault();
    const cleanPrompt = prompt.trim();
    if (!canSubmit) return;

    setIsGenerating(true);
    setProgress(15);
    setError(null);
    setGeneratedResult(null);
    setNaturalDimensions(null);

    try {
      const res = await generateAiImage(
        {
          imageBase64: useSketch ? activeSketch : undefined,
          prompt: cleanPrompt,
          styleId,
          allowTextOnly: !useSketch
        },
        (p) => setProgress(Math.max(15, p))
      );

      setProgress(100);
      setGeneratedResult(res);
    } catch (reason) {
      const { code = "", message } = reason as { code?: string; message?: string };
      if (["SKETCH_UNAVAILABLE", "AI_NOT_CONFIGURED", "IMAGE_CREDIT", "IMAGE_ACCESS"].includes(code)) {
        setCapabilities(await getAiCapabilities());
      }
      setError(message || "Image service unavailable. Try again.");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleInsert = () => {
    if (generatedResult?.imageUrl && naturalDimensions) {
      onGenerate(generatedResult.imageUrl, naturalDimensions.width, naturalDimensions.height);
      onClose();
    }
  };

  const isStageShown = hasSketch || isGenerating || Boolean(generatedResult);

  return (
    <Window title="Generate image" width={560} busy={isGenerating} onClose={onClose}>
      {isStageShown && (
        <div className={`${ui.paper} ${styles.stage}`} data-working={isGenerating}>
          {generatedResult ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img key="result" className={styles.result} src={generatedResult.imageUrl} alt={prompt}
              onLoad={({ currentTarget }) => setNaturalDimensions({ width: currentTarget.naturalWidth, height: currentTarget.naturalHeight })}
              onError={() => {
                setGeneratedResult(null);
                setError("Could not load the generated image. Try again.");
              }} />
          ) : useSketch || (hasSketch && !isGenerating) ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img key="sketch" className={styles.sketch} src={activeSketch} alt="Your drawing" />
          ) : <p className={styles.quote}>{prompt}</p>}
          {isGenerating && (
            <div className={styles.progress} role="progressbar" aria-label="Image generation progress" aria-valuemin={0} aria-valuemax={100}
              aria-valuenow={progress} style={{ "--done": `${progress}%` } as CSSProperties} />
          )}
        </div>
      )}

      {generatedResult ? (
        <>
          <p className={`${ui.hint} ${styles.caption}`}>
            Made {generatedResult.provider ? `by ${generatedResult.provider} ` : ""}from your {generatedResult.sketchGuided ? "drawing" : "text"}
          </p>
          <div className={ui.actions}>
            <button className={ui.secondary} type="button" onClick={() => setGeneratedResult(null)}>Try again</button>
            <button className={ui.primary} type="button" disabled={!naturalDimensions} onClick={handleInsert}>Add to board</button>
          </div>
        </>
      ) : (
        <form className={styles.form} onSubmit={handleGenerate}>
          {hasSketch && !isGenerating && (
            <div className={styles.source}>
              <p className={ui.hint}>
                {useSketch || !capabilities ? `Uses ${isClusterUsed ? "what you drew last" : "the drawing you selected"}.`
                  : "Making images from drawings is not available right now. Your text still works."}
              </p>
              <button type="button" onClick={() => setActiveSketch(undefined)}>Use text only</button>
            </div>
          )}
          {capabilities?.textReason && !useSketch && (
            <p role="status" className={ui.notice}>{availabilityMessage[capabilities.textReason]}</p>
          )}
          <div>
            <label className={ui.label} htmlFor="image-prompt">What should it show?</label>
            <textarea id="image-prompt" ref={inputRef} className={`${ui.input} ${styles.prompt}`} rows={3} maxLength={300} disabled={isGenerating}
              value={prompt} placeholder="A cosy reading corner with a big window and plants"
              onChange={(event) => {
                setPrompt(event.currentTarget.value);
                setError(null);
              }} />
          </div>
          <div>
            <p className={ui.label} id="image-style">Style</p>
            <div className={ui.chips} role="group" aria-labelledby="image-style">
              {AI_IMAGE_STYLES.map(([id, label]) => (
                <button key={id} type="button" disabled={isGenerating} aria-pressed={styleId === id} onClick={() => setStyleId(id)}>{label}</button>
              ))}
            </div>
          </div>
          {error && <p className={ui.notice} role="alert">{error}</p>}
          <div className={ui.actions}>
            <button className={ui.primary} type="submit" disabled={!canSubmit}>
              {isGenerating ? "Generating…" : capabilities ? buttonLabel : "Checking image service…"}
            </button>
          </div>
        </form>
      )}
    </Window>
  );
}
