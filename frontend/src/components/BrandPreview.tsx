import IconButton from "./IconButton"
import { toPublicUrl, type Brand as ApiBrand } from "../lib/api"

type Props = {
  brand: ApiBrand
  onReadMore: () => void
  onContact: () => void
}

export default function BrandPreview({ brand, onReadMore, onContact }: Props) {
  return (
    <div className="flex flex-col rounded-card border-2 border-[#e6e8ec] bg-white h-[500px] w-full rounded-[30px]">
      <div className="w-full h-[160px] bg-[#4b5563] rounded-t-[30px] overflow-hidden shrink-0">
        {brand.imageUrl ? (
          <img
            src={toPublicUrl(
              brand.imageUrl
                ? `${brand.imageUrl}?t=${Date.now()}`
                : ""
            )}
            alt={brand.name}
            className="w-full h-full object-cover"
          />
        ) : null}
      </div>

      <h2 className="text-xl font-bold text-[#2f2b54] mt-5 px-5">{brand.name}</h2>

      <div className="flex-1 px-5">
        <p
          className="overflow-hidden text-base text-[#64748b] mt-[10px] break-words whitespace-normal"
          style={{ display: "-webkit-box", WebkitLineClamp: 5, WebkitBoxOrient: "vertical" }}
        >
          {brand.description}
        </p>
      </div>

      <div className="flex gap-1 px-5">
        {Array.isArray(brand.tags) ? (
          brand.tags
            .filter(t => t && t.trim() !== "")
            .map((t) => (
              <span
                key={t}
                className="text-sm rounded-full border border-[#e6e8ec] bg-[#f0f2f6] text-[#2f2b54] px-5 py-[5px]"
              >
                {t}
              </span>
            ))
        ) : (
          brand.tags && String(brand.tags).trim() !== "" && (
            <span className="text-sm rounded-full border border-[#e6e8ec] bg-[#f0f2f6] text-[#2f2b54] px-5 py-[5px]">
              {String(brand.tags)}
            </span>
          )
        )}
      </div>

      <div className="flex gap-[10px] mt-5 px-5 pb-5">
        <IconButton
          onClick={onReadMore}
          icon={
            <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"
              viewBox="0 0 24 24"><path fill="currentColor"
              d="M18 10h-4V6a2 2 0 0 0-4 0l.071 4H6a2 2 0 0 0 0 4l4.071-.071L10 18a 2 2 0 0 0 4 0v-4.071L18 14a2 2 0 0 0 0-4"/></svg>
          }
          text="Read more"
          className="border-2 border-[#2f2b54] bg-white text-[#2f2b54] h-[51px] rounded-full justify-center text-sm font-bold text-nowrap px-5 gap-2 hover:bg-[#f0f2f6] transition"
        />

        <IconButton
          onClick={onContact}
          icon={
            <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"
              viewBox="0 0 24 24"><path fill="currentColor"
              d="M19 4H5a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h14a3 3 0 0 0 3-3V7a3 3 0 0 0-3-3m-.67 2L12 10.75L5.67 6ZM19 18H5a1 1 0 0 1-1-1V7.25l7.4 5.55a1 1 0 0 0 .6.2a1 1 0 0 0 .6-.2L20 7.25V17a1 1 0 0 1-1 1"/></svg>
          }
          text="Contact"
          className="bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] h-[51px] w-full rounded-full justify-center text-white text-sm font-bold px-5 gap-2 hover:bg-[#49476c] transition"
        />
      </div>
    </div>
  )
}