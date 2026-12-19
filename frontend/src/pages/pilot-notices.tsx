import { Link } from 'react-router'

export function PilotNotice({ privacy = false }: { privacy?: boolean }) {
  return (
    <article className="info">
      <h1 className="page-title">
        {privacy ? 'Draft privacy notice' : 'Draft terms of use'}
      </h1>
      <p className="lead">
        Pilot draft. Professional review is required before public launch.
      </p>
      {privacy ? (
        <>
          <h2>Finding a branch</h2>
          <p>
            You can search without an account or location. If you choose to
            share your location, MedicineMap uses the coordinates to calculate
            straight-line distance. Live location follows your device while the
            finder or a branch page is open. You can stop it at any time. The
            application does not save precise customer locations or an
            identifiable history of medicine searches.
          </p>
          <h2>Maps and directions</h2>
          <p>
            Opening a map sends tile requests for the displayed area to the map
            provider. That provider can receive your IP address. Requesting a
            route or travel estimates sends the origin and branch coordinates to
            the routing service named on the map. With live location enabled,
            the route updates as you move. The routing provider may keep request
            logs. Stop navigation or the route preview and turn off travel
            estimates to end these updates. Opening external directions takes
            you to an external provider. You can use the branch list and address
            without opening the map.
          </p>
          <h2>Accounts and corrections</h2>
          <p>
            Optional customer accounts store your email, a password hash, and
            the pharmacies, medicine lists and availability alerts you
            explicitly save. These can reveal sensitive interests. Remove saved
            items under Saved or delete your customer account from Account. If
            you enable external alerts, a delivery provider receives your email
            or browser push subscription and a generic notice without medicine
            names. Browser language and text size preferences stay on this
            device.
          </p>
          <p>
            The portal uses session and security cookies. Appearance preferences
            stay in your browser. The service keeps staff assignments, pharmacy
            business contacts, verification decisions, stock observations and
            their audit history. Customer corrections use predefined reasons.
            Please keep medical details out of support requests.
          </p>
          <h2>Contact and retention</h2>
          <p>
            The pilot operator must publish its identity, privacy contact,
            retention periods and procedures for access or correction before
            launch. Operational monitoring records request identifiers, timing
            and status. For a listing correction, use the action on the branch
            page.
          </p>
        </>
      ) : (
        <>
          <h2>What a listing tells you</h2>
          <p>
            Availability comes from a participating pharmacy’s last report.
            Stock can change before you arrive. Check the confirmation time and
            call the branch before traveling. An expired or missing confirmation
            appears as Unconfirmed.
          </p>
          <h2>Scope of the service</h2>
          <p>
            MedicineMap is a directory. It does not dispense or sell medicines,
            guarantee stock, recommend medicines or substitutions, or provide
            diagnosis, prescriptions or dosage advice. Consult a qualified
            healthcare professional for clinical questions.
          </p>
          <h2>Verification and responsible use</h2>
          <p>
            Verification records an internal review of the participating branch.
            Government authorities make official licensing decisions. Staff
            should report only observations they can confirm, use their own
            accounts and protect private branch information.
          </p>
          <h2>Problems with a listing</h2>
          <p>
            Use the branch correction action to flag inaccurate details. The
            pilot operator must finalize the service contact, dispute process
            and terms with a qualified reviewer before public launch.
          </p>
        </>
      )}
      <Link className="text-action" to="/help">
        Help and contact
      </Link>
    </article>
  )
}
