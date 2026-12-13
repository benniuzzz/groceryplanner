import { ShoppingBasket } from 'lucide-react'

// Local thumbnails from Spoonacular's ingredient image collection.
const images = import.meta.glob<string>('../assets/ingredients/*.jpg', {
  eager: true,
  import: 'default',
})

const aliases: Record<string, string> = {
  avocados: 'avocado',
  'baby-spinach': 'spinach',
  blueberry: 'blueberries',
  carrot: 'carrots',
  'cherry-tomato': 'cherry-tomatoes',
  'chicken-breast': 'chicken-breasts',
  cucumbers: 'cucumber',
  lemons: 'lemon',
  'parmesan-cheese': 'parmesan',
  'red-onions': 'red-onion',
  'salmon-fillet': 'salmon',
  'salmon-fillets': 'salmon',
  sourdough: 'sourdough-bread',
  strawberry: 'strawberries',
}

export function IngredientImage({ name, className }: { name: string; className: string }) {
  const key = name.trim().toLowerCase().replace(/\s+/g, '-')
  const src = images[`../assets/ingredients/${aliases[key] ?? key}.jpg`]

  return src ? (
    <img src={src} alt="" className={`${className} shrink-0 rounded-lg bg-white object-contain dark:p-0.5`} />
  ) : (
    <span className={`${className} grid shrink-0 place-items-center rounded-lg bg-soft text-accent`}>
      <ShoppingBasket size={18} />
    </span>
  )
}
