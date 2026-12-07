/** One raster asset keeps the mark identical across fonts and screen sizes. */
export default function BrandMark({className='brand-mark'}:{className?:string}){
 return <img className={className} src="/binder-logo.png" alt="" aria-hidden="true" width={256} height={256}/>;
}
