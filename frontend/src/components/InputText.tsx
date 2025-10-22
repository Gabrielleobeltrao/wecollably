import { IMaskInput } from 'react-imask'
import type { MouseEventHandler, ChangeEventHandler } from "react"

type InoutTextProps = {
    type?: string
    placeholder?: string
    text?: string
    value?: string
    min?: number
    className?: string
    mask?: string
    required?: boolean
    onClick?: MouseEventHandler<HTMLInputElement>
    onChange?: ChangeEventHandler<HTMLInputElement>
}

export default function InputText({type ,placeholder, text, value, min, className, mask, required, onClick, onChange}: InoutTextProps) {
    return(
        <div className={`flex flex-col gap-1 w-full ${className}`}>
            <h3 className='text-base text-[#2f2b54]'>{text}</h3>
            <IMaskInput 
                type={type ?? "text"}
                placeholder={placeholder}
                value={value}
                min={min}
                className={`bg-[#e6e8ec] rounded-full min-h-[40px] w-full px-5 text-base font-bold
                placeholder:text-gray-600 focus:outline-none`}
                mask={mask ?? ""}
                required={required}
                onClick={onClick}
                onChange={onChange}
            />
        </div>
    )
}