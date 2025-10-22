type Props = {
    value: string
    onChange: (v: string) => void
}

export default function BrandsSearch({ value, onChange }: Props) {
    return(
        <div className="relative w-full z-0">
            <input
                value={value}
                onChange={(e) => onChange(e.target.value)}
                type="text"
                className="w-full h-[40px] pl-[40px] pr-5 rounded-2xl border-2 border-[#e6e8ec] bg-white text-[#98a2b3] text-base font-bold
                placeholder:text-[#98a2b3] focus:outline-none
                "
                placeholder="Search"
            />
            <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-[#98a2b3] pointer-events-none"
                fill="currentColor"
                stroke="currentColor"
            >
                <path d="M9.5 16q-2.725 0-4.612-1.888T3 9.5t1.888-4.612T9.5 3t4.613 1.888T16 9.5q0 1.1-.35 2.075T14.7 13.3l5.6 5.6q.275.275.275.7t-.275.7t-.7.275t-.7-.275l-5.6-5.6q-.75.6-1.725.95T9.5 16m0-2q1.875 0 3.188-1.312T14 9.5t-1.312-3.187T9.5 5T6.313 6.313T5 9.5t1.313 3.188T9.5 14" />
            </svg>
        </div>
    )
}