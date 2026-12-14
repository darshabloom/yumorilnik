import LocalizedText from "@/components/LocalizedText";
import Link from "next/link";
import { supabaseServer } from "@/lib/supabaseServer";
import { aucklandEventDate, formatNzEventDate } from "@/lib/aucklandEventDate";

// Event publication and date changes must be reflected on every request.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export default async function EventsPage() {
 const today = aucklandEventDate();
 const {data: events,error} = await supabaseServer.from("events").select("id,slug,title,title_en,event_date,event_time,location,image_url,event_type,external_url").eq("is_active",true).gte("event_date",today).order("event_date",{ascending:true});
 return <main className="min-h-screen bg-[#fffaf1] px-5 py-12 text-black sm:px-10 lg:px-[6vw]">
  <h1 className="text-4xl font-black sm:text-6xl"><LocalizedText ru="Афиша" en="Events"/></h1>
  <p className="mt-3 text-lg"><LocalizedText ru="Ближайшие мероприятия Юморильника" en="Upcoming Yumorilnik events"/></p>
  {error?<p role="alert" className="mt-8"><LocalizedText ru="Не удалось загрузить афишу." en="Could not load the events."/></p>:!events?.length?<p className="mt-8 rounded-xl bg-white p-8"><LocalizedText ru="Скоро новые мероприятия!" en="More events coming soon!"/></p>:
  <div className="mt-10 grid gap-6 md:grid-cols-2 xl:grid-cols-3">{events.map(event=><Link prefetch={false} key={event.id} href={event.event_type==="external"&&event.external_url?event.external_url:"/events/"+event.slug} target={event.event_type==="external"?"_blank":undefined} rel={event.event_type==="external"?"noopener noreferrer":undefined} className="overflow-hidden rounded-xl border bg-white hover:shadow-xl">
   {event.image_url?<img src={event.image_url} alt="" className="aspect-[16/10] w-full object-cover"/>:<div className="flex aspect-[16/10] items-center justify-center bg-[#f5a047]/30">Юморильник</div>}
   <div className="space-y-3 p-5"><p className="text-sm font-semibold">{formatNzEventDate(event.event_date)} · {event.event_time.slice(0,5)}</p><h2 className="text-2xl font-black"><LocalizedText ru={event.title} en={event.title_en||event.title}/></h2><p>{event.location}</p><p className="font-bold underline">{event.event_type==="external"?"External tickets ↗":<LocalizedText ru="Подробнее →" en="Details →"/>}</p></div>
  </Link>)}</div>}
 </main>;
}