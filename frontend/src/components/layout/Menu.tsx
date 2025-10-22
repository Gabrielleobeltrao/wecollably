import { Link, useLocation } from "react-router-dom"
import IconButton from "../IconButton";
import { useEffect, useState } from "react";

export default function Menu () {

    const location = useLocation()

    const [role, setRole] = useState<string | null>(null)

    useEffect(() => {
        const raw = localStorage.getItem("user")
        if (raw) {
        try {
            const user = JSON.parse(raw)
            setRole(user?.role ?? null)
        } catch {
            setRole(null)
        }
        }
    }, [])

    const pagesCreator = [
        { label: "home", icon: (<svg xmlns="http://www.w3.org/2000/svg" width="36" height="41" viewBox="0 0 24 24"><path fill="currentColor" d="M6 19h3v-5q0-.425.288-.712T10 13h4q.425 0 .713.288T15 14v5h3v-9l-6-4.5L6 10zm-2 0v-9q0-.475.213-.9t.587-.7l6-4.5q.525-.4 1.2-.4t1.2.4l6 4.5q.375.275.588.7T20 10v9q0 .825-.588 1.413T18 21h-4q-.425 0-.712-.288T13 20v-5h-2v5q0 .425-.288.713T10 21H6q-.825 0-1.412-.587T4 19m8-6.75"/></svg>), path: "/HomeCreator" },
        { label: "brands", icon: (<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><path d="M6.5 7.5a1 1 0 1 0 2 0a1 1 0 1 0-2 0"/><path d="M3 6v5.172a2 2 0 0 0 .586 1.414l7.71 7.71a2.41 2.41 0 0 0 3.408 0l5.592-5.592a2.41 2.41 0 0 0 0-3.408l-7.71-7.71A2 2 0 0 0 11.172 3H6a3 3 0 0 0-3 3"/></g></svg>), path: "/brands" },
        { label: "template", icon: (<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 256 256"><g fill="currentColor"><path d="m216 160l-56 56v-56Z"/><path d="M88 96a8 8 0 0 1 8-8h64a8 8 0 0 1 0 16H96a8 8 0 0 1-8-8m8 40h64a8 8 0 0 0 0-16H96a8 8 0 0 0 0 16m32 16H96a8 8 0 0 0 0 16h32a8 8 0 0 0 0-16m96-104v108.69a15.86 15.86 0 0 1-4.69 11.31L168 219.31a15.86 15.86 0 0 1-11.31 4.69H48a16 16 0 0 1-16-16V48a16 16 0 0 1 16-16h160a16 16 0 0 1 16 16M48 208h104v-48a8 8 0 0 1 8-8h48V48H48Zm120-40v28.7l28.69-28.7Z"/></g></svg>), path: "/template" },
        { label: "activity", icon: (<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><path d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0"/><path d="M12 7v5l3 3"/></g></svg>), path: "/activity" },
    ]

    const pagesAdm = [
        { label: "manageBrands", icon: (<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 24 24">
        <g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><path d="M6.5 7.5a1 1 0 1 0 2 0a1 1 0 1 0-2 0" /><path d="M21.002 13a2.4 2.4 0 0 0-.706-1.704l-7.71-7.71A2 2 0 0 0 11.172 3H6a3 3 0 0 0-3 3v5.172a2 2 0 0 0 .586 1.414l7.71 7.71c.471.47 1.087.706 1.704.706M16 19h6m-3-3v6" /></g></svg>), path: "/adm/brands" },
        { label: "searchEmail", icon: (<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 24 24"><path fill="currentColor" d="M13 19c0-.34.04-.67.09-1H4V8l8 5l8-5v5.09c.72.12 1.39.37 2 .72V6c0-1.1-.9-2-2-2H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h9.09c-.05-.33-.09-.66-.09-1m7-13l-8 5l-8-5zm0 9v3h3v2h-3v3h-2v-3h-3v-2h3v-3z"/></svg>), path: "/adm/searchemail" },
    ]

    return(
        <div 
            className="flex flex-col justify-between items-center w-[60px] lg:w-[80px] h-full pt-[30px] pb-[40px] gradient-brand rounded-[30px]"
        >
            <img src="/wecollably-white.svg" className="h-[64px] w-[55px]"/>
            {(role === "Creator" || role === "Adm") && (
                <div className="flex flex-col w-full h-full mt-[60px] gap-[10px]">
                    {pagesCreator.map((page) => (
                        <Link 
                            key={page.path}
                            to={page.path}
                            className="flex w-full h-[60px] justify-center"
                        >
                            <IconButton 
                                icon= {page.icon}
                                className="text-white ml-[12px] lg:ml-[24px]"
                            />
                            <div className={`h-full w-[10px] rounded-l-[5px] ml-auto
                                ${location.pathname === page.path ? "bg-white" : "bg-opacity-0"}
                            `}></div>
                        </Link>
                    ))}
                </div>
            )}
            {(role === "Adm") && (
                <div className="flex flex-col w-full h-full mt-[60px] gap-[10px]">
                    {pagesAdm.map((page) => (
                        <Link 
                            key={page.path}
                            to={page.path}
                            className="flex w-full h-[60px] justify-center"
                        >
                            <IconButton 
                                icon= {page.icon}
                                className="text-white ml-[12px] lg:ml-[24px]"
                            />
                            <div className={`h-full w-[10px] rounded-l-[5px] ml-auto
                                ${location.pathname === page.path ? "bg-white" : "bg-opacity-0"}
                            `}></div>
                        </Link>
                    ))}
                </div>
            )}
            {(role === "Creator" || role === "Adm") && (
                <div className="w-full">
                    <Link
                        to="/profile-influencer"
                        className="flex w-full h-[60px] justify-center"
                    >
                        <IconButton 
                            icon= {<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2.5"><path stroke-linejoin="round" d="M4 18a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z"/><circle cx="12" cy="7" r="3"/></g></svg>}
                            className="text-white ml-[12px] lg:ml-[24px]"
                        />
                        <div className={`h-full w-[10px] rounded-l-[5px] ml-auto
                            ${location.pathname === "/profile-influencer" ? "bg-white" : "bg-opacity-0"}
                        `}></div>
                    </Link>
                </div>
            )}
        </div>
    )
}