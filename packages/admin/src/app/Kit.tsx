/*
 * Development only: every base component on one page, to check our tokens in light, dark and RTL.
 * Not shipped: App.tsx mounts it only when import.meta.env.DEV.
 */
import { GearSix, MagnifyingGlass } from '@phosphor-icons/react';
import { toast } from 'sonner';
import { Badge } from '@/ui/base/badge';
import { Button } from '@/ui/base/button';
import { Checkbox } from '@/ui/base/checkbox';
import { Input } from '@/ui/base/input';
import { Label } from '@/ui/base/label';
import { Switch } from '@/ui/base/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/base/tabs';
import { Textarea } from '@/ui/base/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/base/tooltip';
import { useI18n } from '@/i18n/i18n';
import { UI_LOCALES } from '@/i18n/messages';
import { useTheme, type ThemeMode } from '@/theme/theme';

export function Kit() {
  const { locale, setLocale } = useI18n();
  const { mode, setMode } = useTheme();
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-6 p-8">
      <div className="flex flex-wrap gap-2">
        {UI_LOCALES.map((l) => (
          <Button key={l.code} variant={l.code === locale ? 'default' : 'outline'} onClick={() => setLocale(l.code)}>
            {l.label}
          </Button>
        ))}
        {(['light', 'dark', 'system'] as ThemeMode[]).map((m) => (
          <Button key={m} variant={m === mode ? 'secondary' : 'ghost'} onClick={() => setMode(m)}>
            {m}
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button>Enregistrer</Button>
        <Button variant="outline">
          <GearSix data-icon="inline-start" />
          Réglages
        </Button>
        <Button variant="secondary">Dupliquer</Button>
        <Button variant="ghost">Annuler</Button>
        <Button variant="destructive">Supprimer</Button>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button size="icon" variant="outline" aria-label="Rechercher">
              <MagnifyingGlass />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Rechercher (Ctrl+K)</TooltipContent>
        </Tooltip>
        <Button variant="outline" onClick={() => toast.success('Page enregistrée')}>
          Toast
        </Button>
      </div>
      <div className="flex gap-2">
        <Badge>Publié</Badge>
        <Badge variant="secondary">Brouillon</Badge>
        <Badge variant="outline">fr</Badge>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="kit-title">Titre</Label>
        <Input id="kit-title" placeholder="Un titre clair" />
        <Label htmlFor="kit-title-ar">العنوان</Label>
        <Input id="kit-title-ar" dir="rtl" lang="ar" defaultValue="مجموعة المعلنين بالمغرب" />
        <Textarea placeholder="Texte" />
      </div>
      <div className="flex items-center gap-6">
        <label className="flex items-center gap-2">
          <Checkbox defaultChecked /> Publié
        </label>
        <label className="flex items-center gap-2">
          <Switch defaultChecked /> Visible
        </label>
      </div>
      <Tabs defaultValue="fr">
        <TabsList>
          <TabsTrigger value="fr">Français</TabsTrigger>
          <TabsTrigger value="en">English</TabsTrigger>
          <TabsTrigger value="ar">العربية</TabsTrigger>
        </TabsList>
        <TabsContent value="fr" className="text-muted-foreground">
          Contenu en français
        </TabsContent>
      </Tabs>
    </main>
  );
}
