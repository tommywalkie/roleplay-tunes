import { Sparkles } from 'lucide-react';
import { Icon } from '../components/ui';

// Match model IDs before display names. A routing provider is not necessarily the model lab.
const local = (name: string) =>
  name.includes('.') ? `/provider-icons/${name}` : `/provider-icons/${name}.svg`;
export const modelIcons: { match: RegExp; url: string; monochrome?: boolean; wide?: boolean }[] = [
  { match: /^openrouter$/i, url: local('openrouter'), monochrome: true },
  { match: /^(deepseek|deepseek-ai)\b/i, url: local('deepseek-color') },
  {
    match: /^(mistral|mistralai|ministral|magistral|codestral|devstral|pixtral|mixtral|voxtral)\b/i,
    url: local('mistral-color'),
  },
  { match: /^(openai|gpt|o[134])\b/i, url: local('openai'), monochrome: true },
  { match: /^(anthropic|claude)\b/i, url: local('claude-color') },
  { match: /^(google|gemini|gemma)\b/i, url: local('gemini-color') },
  { match: /^(amazon|nova)\b/i, url: local('amazon-bedrock.svg') },
  { match: /^groq\b/i, url: local('groq.png') },
  { match: /^cerebras\b/i, url: local('cerebras.png') },
  { match: /^liquid\b/i, url: local('liquid.png') },
  { match: /^inception\b/i, url: local('inception.svg') },
  { match: /^(nvidia|nemotron)\b/i, url: local('nvidia.png') },
  { match: /^(xiaomi|mimo)\b/i, url: local('xiaomi.png') },
  { match: /^aion(-labs)?\b/i, url: local('aion-labs.png') },
  { match: /^(thinkingmachines|thinking-machines|inkling|tngtech)\b/i, url: local('thinkingmachines.jpg'), wide: true },
  { match: /^(prism-ml|prismml)\b/i, url: local('prism-ml.svg') },
  { match: /^inclusionai\b/i, url: local('inclusionai.svg') },
  { match: /^tencent\b/i, url: local('tencent.svg') },
  { match: /^stepfun\b/i, url: local('stepfun.svg') },
  { match: /^upstage\b/i, url: local('upstage.svg') },
  { match: /^bytedance(-seed)?\b/i, url: local('bytedance.svg') },
  { match: /^(microsoft|phi)\b/i, url: local('microsoft.svg') },
  { match: /^nousresearch\b/i, url: local('nousresearch.svg') },
  { match: /^siliconflow\b/i, url: local('siliconflow.svg') },
  { match: /^(together|togetherai)\b/i, url: local('together.png') },
  { match: /^deepinfra\b/i, url: local('deepinfra.webp') },
  { match: /^nebius\b/i, url: local('nebius.png') },
  { match: /^(meta|llama)\b/i, url: local('meta-color') },
  { match: /^(qwen|alibaba)/i, url: local('qwen-color') },
  { match: /^(x-ai|xai|grok)\b/i, url: local('xai'), monochrome: true },
  { match: /^(cohere|command-r)\b/i, url: local('cohere-color') },
  { match: /^(perplexity|sonar)\b/i, url: local('perplexity-color') },
  { match: /^(moonshotai|kimi)\b/i, url: local('moonshot'), monochrome: true },
  { match: /^(z-ai|z\.ai|zai|glm)\b/i, url: local('z-ai.svg') },
  { match: /^minimax\b/i, url: local('minimax-color') },
];

export function ProviderIcon({ id, name = '' }: { id: string; name?: string }) {
  const mark =
    modelIcons.find((r) => r.match.test(id)) ?? modelIcons.find((r) => r.match.test(name));
  if (!mark) return <Icon icon={Sparkles} className="size-5 shrink-0 text-ink-2" />;
  return (
    <img
      className={
        mark.wide
          ? 'h-6 w-auto max-w-24 shrink-0'
          : mark.monochrome
            ? 'size-5 shrink-0 invert'
            : 'size-5 shrink-0'
      }
      src={mark.url}
      alt=""
      loading="lazy"
    />
  );
}
